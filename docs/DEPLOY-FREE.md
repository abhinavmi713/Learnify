# Deploying Learnify for free (no domain needed)

A $0 setup for a portfolio. The full architecture (separate worker, RabbitMQ, Redis, Elasticsearch, AI
service) is in `DEPLOYMENT.md`; this guide runs the same code in a smaller shape.

```
https://<site>.vercel.app          Vercel: the React build
   └─ /api/*  ── rewrite ──▶  https://<api>.onrender.com   Render free web service: API + background jobs
https://<api>.onrender.com/socket.io   Socket.IO, directly (Vercel can't proxy WebSockets)
MongoDB Atlas M0 · Brevo (email over HTTPS) · Cloudinary · Razorpay test mode
```

What's different from the full setup, and why:

| Choice | Why |
|---|---|
| API calls go through the Vercel site (`/api` rewrite) | The refresh cookie stays first-party on `*.vercel.app` without a custom domain, so Safari and Firefox keep users logged in |
| Socket.IO connects to Render directly | Vercel rewrites don't carry WebSockets; sockets authenticate with the access token, not the cookie, so this is fine |
| No worker, no RabbitMQ (`RUN_WORKER_IN_API=1`) | A Render background worker needs a paid instance; the same consumers run inside the API through the outbox relay |
| Email through Brevo's HTTPS API | Render's free web services block outbound SMTP (ports 25, 465, 587) |
| No Redis | One instance: cache and rate limits work in memory |
| No Elasticsearch, no AI service | Search falls back to MongoDB; the chatbot gives plain answers if `GEMINI_API_KEY` is set |
| `TRUST_PROXY=2` | Requests pass through two proxies (Vercel, then Render); this makes rate limits and audit entries see the visitor's IP |

Free-tier limits to know: the Render service sleeps after 15 minutes without traffic and takes about a minute
to wake (step 10 keeps it awake), and Atlas M0 has 512 MB of storage.

---

## 0. Before you start

1. **Rotate secrets that were ever committed**: in Cloudinary (Settings → API Keys) create a new API secret,
   in Razorpay regenerate the test key, and revoke the old Gmail app password. Use only new values below.
2. **Generate the encryption key** on your machine and keep the output for step 5:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
3. **Pick two names** now, because each service needs the other's address:
   - Render service name, e.g. `learnify-api-abhinav` → `https://learnify-api-abhinav.onrender.com`
   - Vercel project name, e.g. `learnify-abhinav` → `https://learnify-abhinav.vercel.app`

   If Render or Vercel adds a suffix because a name is taken, use the address they show you instead.

## 1. MongoDB Atlas (database)

1. <https://cloud.mongodb.com> → create a project → **Create** a cluster → **M0 (free)**, provider AWS, region
   **Singapore (ap-southeast-1)** (closest to Render's Singapore region).
2. **Database Access** → Add user → password authentication, *Autogenerate* a password, role
   *Read and write to any database*. Save the password.
3. **Network Access** → Add IP Address → `0.0.0.0/0` (Render's free plan has no fixed IPs; the strong password
   protects the database).
4. **Connect** → Drivers → copy the string and add the database name `learnify`:
   `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/learnify?retryWrites=true&w=majority`

Atlas clusters are replica sets, so Learnify's transactions work. Indexes are created by the API on first start.

## 2. Brevo (email)

1. <https://www.brevo.com> → sign up (free: 300 emails a day).
2. **Senders, domains & dedicated IPs → Senders** → add the address emails should come from (your Gmail is
   fine) and click the link Brevo emails you to verify it.
3. **SMTP & API → API Keys** → generate a key. Save it.

## 3. Cloudinary (images and videos)

From the Cloudinary dashboard, note the **cloud name**, **API key** and the **new API secret** from step 0.

## 4. Razorpay (test mode)

In the Razorpay dashboard, switch to **Test Mode** → Account & Settings → API Keys → note the **key id**
(`rzp_test_…`) and **key secret**.

## 5. Render (API)

1. <https://dashboard.render.com> → **New → Web Service** → connect GitHub → pick the `Learnify` repository.
2. Settings:

   | Field | Value |
   |---|---|
   | Name | the Render name from step 0 |
   | Region | Singapore |
   | Branch | `main` |
   | Root Directory | `server` |
   | Language / Runtime | Docker |
   | Instance Type | Free |
   | Health Check Path (Advanced) | `/health` |
   | Auto-Deploy (Advanced) | After CI checks pass |

3. **Environment variables** (Advanced → Add Environment Variable). Use *Generate* where it says so:

   | Key | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `TRUST_PROXY` | `2` |
   | `CLIENT_URL` | `https://<vercel-name>.vercel.app` (no trailing slash) |
   | `MONGODB_URL` | the Atlas string from step 1 |
   | `JWT_SECRET` | *Generate* |
   | `METRICS_TOKEN` | *Generate* |
   | `ENCRYPTION_KEY` | the 64-character key from step 0 |
   | `RUN_WORKER_IN_API` | `1` |
   | `BREVO_API_KEY` | from step 2 |
   | `MAIL_FROM` | `Learnify <the-sender-you-verified@gmail.com>` |
   | `CLOUD_NAME`, `API_KEY`, `API_SECRET` | from step 3 |
   | `FOLDER_NAME` | `Learnify` |
   | `RAZORPAY_KEY`, `RAZORPAY_SECRET` | from step 4 |
   | `GEMINI_API_KEY` | optional: a key from <https://aistudio.google.com> for the chatbot |

4. **Create Web Service**. The first build takes a few minutes. When it's live, open
   `https://<render-name>.onrender.com/health`: it should say `"status":"ok"` with `mongo` up.

## 6. Point the site at the API

Vercel needs to know where to send `/api` requests. Add this as the **first** entry of `rewrites` in
`vercel.json` (before the `/(.*)` one), with your Render address, then commit and push:

```json
{ "source": "/api/(.*)", "destination": "https://<render-name>.onrender.com/api/$1" }
```

## 7. Vercel (frontend)

1. <https://vercel.com/new> → import the `Learnify` repository. Project name: the Vercel name from step 0.
   Framework preset: Create React App. Root directory: `./`.
2. **Environment Variables**:

   | Key | Value |
   |---|---|
   | `REACT_APP_BASE_URL` | `https://<vercel-name>.vercel.app` (the site's own address) |
   | `REACT_APP_SOCKET_URL` | `https://<render-name>.onrender.com` |
   | `REACT_APP_RAZORPAY_KEY` | the `rzp_test_…` key id (public; never the secret) |

3. **Deploy**. Open the site; the home page should list courses (none yet) without errors.

If the address Vercel gives differs from what you used in `CLIENT_URL` or `REACT_APP_BASE_URL`, update both and
redeploy both.

## 8. First admin and categories

From your machine (Git Bash), in `server/`, with the Atlas string from step 1:

```bash
MONGODB_URL='<atlas string>' ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='<a long password>' ADMIN_FIRST_NAME=You ADMIN_LAST_NAME=Admin npm run create-admin
```

Then on the site: log in as that admin → **Settings → Security → turn on two-factor authentication** (admin
tools need it in production) → create a few categories. Sign up as an instructor with another email to
publish courses, and approve them as the admin. Don't run `seed:demo` here: its passwords are public.

## 9. Razorpay webhook

Razorpay dashboard (Test Mode) → Webhooks → **Add**:
- URL: `https://<vercel-name>.vercel.app/api/v1/payment/webhook`
- Events: `payment.captured`, `refund.processed`, `payment.dispute.created`
- Secret: make up a long random string, and add it on Render as `RAZORPAY_WEBHOOK_SECRET`.

## 10. Keep it awake and watched

Create a free monitor at <https://uptimerobot.com> (or cron-job.org): HTTP check of
`https://<render-name>.onrender.com/health` every 5 minutes, with email alerts. That stops the free service
sleeping (one service running all month fits in Render's 750 free hours) and tells you if it goes down.

## 11. Go-live checks

- [ ] `/health` is ok and `/api/docs` on the API answers 404
- [ ] Sign up and receive the OTP email (check spam the first time)
- [ ] Stay logged in for more than 15 minutes, in Safari or Firefox too: the session refreshes silently
- [ ] As an instructor, upload a thumbnail and a lecture video; publish; approve as admin
- [ ] Enroll in a free course; buy a paid one with Razorpay test card `4111 1111 1111 1111`, any future
      expiry, any CVV, OTP from the test page
- [ ] Live notifications or lecture Q&A update without a refresh (the socket works)
- [ ] Admin → Audit log: your login shows **your** IP address, not a Vercel one (otherwise `TRUST_PROXY` is wrong)
- [ ] Render logs show no "missing indexes" error
