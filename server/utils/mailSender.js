const nodemailer = require("nodemailer")
const logger = require("./logger")

// Two ways to send, chosen by configuration:
//
//   BREVO_API_KEY       Brevo's HTTPS API. Use it where outbound SMTP is blocked,
//                       such as Render's free web services (ports 25, 465 and 587).
//                       The MAIL_FROM address must be a sender verified in Brevo.
//
//   MAIL_HOST, MAIL_PORT, MAIL_USER, MAIL_PASS
//                       any SMTP provider (Gmail, Amazon SES, Resend, Postmark...).
//                       MAIL_SECURE=true for implicit TLS (port 465).
//
//   MAIL_FROM="Learnify <no-reply@yourdomain>"   sender for both (defaults to MAIL_USER)
const BREVO_URL = "https://api.brevo.com/v3/smtp/email"

let transporter
function getTransporter() {
  if (!process.env.MAIL_HOST || !process.env.MAIL_USER || !process.env.MAIL_PASS) {
    throw new Error("Mail is not configured (set BREVO_API_KEY, or MAIL_HOST, MAIL_USER and MAIL_PASS)")
  }
  if (!transporter) {
    const port = Number(process.env.MAIL_PORT) || 587
    transporter = nodemailer.createTransport({
      host: process.env.MAIL_HOST,
      port,
      secure: process.env.MAIL_SECURE === "true" || port === 465,
      auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
    })
  }
  return transporter
}

// "Learnify <a@b.com>" -> { name: "Learnify", email: "a@b.com" }; "a@b.com" -> { email }
function parseAddress(value) {
  const text = String(value || "").trim()
  const match = text.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/)
  if (match) return { ...(match[1] ? { name: match[1].trim() } : {}), email: match[2].trim() }
  return { email: text }
}

async function sendWithBrevo({ from, to, subject, html }) {
  const res = await fetch(BREVO_URL, {
    method: "POST",
    headers: { "api-key": process.env.BREVO_API_KEY, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ sender: parseAddress(from), to: [{ email: to }], subject, htmlContent: html }),
    signal: AbortSignal.timeout(10000),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`Brevo answered ${res.status}: ${body.message || body.code || "no details"}`)
  return { messageId: body.messageId, provider: "brevo" }
}

// Resolves with the provider's result, or REJECTS on failure, so callers (and the
// queue's retries) can tell "the email never went" from success.
const mailSender = async (email, title, body) => {
  const from = process.env.MAIL_FROM || `"Learnify" <${process.env.MAIL_USER}>`
  try {
    const info = process.env.BREVO_API_KEY
      ? await sendWithBrevo({ from, to: email, subject: title, html: body })
      : await getTransporter().sendMail({ from, to: email, subject: title, html: body })
    logger.info({ to: email, subject: title }, "email sent")
    return info
  } catch (error) {
    logger.error({ to: email, subject: title, err: error.message }, "email failed")
    throw error
  }
}

module.exports = mailSender
module.exports.parseAddress = parseAddress
