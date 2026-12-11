# Moving www.baid-x.com from Vercel to Cloudflare

Why: Vercel's free Hobby plan is for non-commercial use only. Cloudflare's free Workers plan allows business use.

## How it works

- One Cloudflare Worker named `baid-x-website` (`wrangler.toml`).
- Static files (every page, `app/`, images, fonts) are built into `dist/` by `scripts/cf-build.js`. Cloudflare serves them directly at their exact paths (`/about.html` stays `/about.html`). These requests are free and unlimited.
- `/api/*` runs `cloudflare/worker.js`. It runs the same files in `api/` through a small adapter (`cloudflare/node-adapter.js`); the route list is `cloudflare/routes.js`. Nothing in `api/` changed.
- The daily Paystack sweep (03:00 UTC) is a Cron Trigger on the same Worker.
- Free limits: 100,000 Worker requests a day (only `/api`, `/` and folder pages count) and 10 ms of CPU per request (waiting on Supabase or Paystack does not count).
- Supabase stays exactly as it is.

## Developer commands

- Build `dist/`: `node scripts/cf-build.js`
- Run locally: `npx wrangler@4 dev`. Put local test values in `.dev.vars`, which is never committed.
- Deploy: `npx wrangler@4 deploy`

## Owner steps

Vercel keeps serving the site until the last step.

1. **Run the database update.**
   Supabase → SQL Editor → paste `supabase/phase28_api_host.sql` → Run.
   This points the SMS triggers at `www.baid-x.com`. It works on Vercel today too.

2. **Create the Worker.**
   Cloudflare dashboard → Workers & Pages → Create → Import a repository → `edstudios73-svg/baid-x-website-`.
   - Branch: `cloudflare` for now. Change it to the production branch after the switch.
   - Build command: `npm install`
   - Deploy command: `npx wrangler deploy`

3. **Add the secrets.**
   Worker → Settings → Variables and Secrets. Add each one as type **Secret**, with the same values Vercel has:
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `PAYSTACK_SECRET_KEY`
   - `CRON_SECRET`
   - Zend messaging: `ZEND_API_KEY` and `ZEND_WEBHOOK_SECRET` (Secret); `ZEND_EMAIL_FROM` = `Baiden Creatives <hello@baid-x.com>`; `MESSAGING_PHONE_AUTH` = `true`; `MESSAGING_LIVE` = `true` once ready to send; `ZEND_SENDER_ID` = `BAID-X` (approved in Zend; it is also the account's default). SasuSync is no longer used.
   - `ANTHROPIC_API_KEY` only if it is used here (BAID Bot's key lives in Supabase)

   Copy the values from where you keep them, or create new ones. Vercel won't show "Sensitive" values again.

4. **Test on the free address.**
   Open `https://baid-x-website.<your-account>.workers.dev`. Check:
   - the home page
   - sign in with email
   - sign in with phone
   - a Paystack test checkout

5. **Switch the domain.**
   - Worker → Settings → Domains & Routes → Add → Custom domain → `www.baid-x.com`. Cloudflare replaces the Vercel DNS record for www.
   - Rules → Redirect Rules → new rule: hostname equals `baid-x.com` → `https://www.baid-x.com${path}`, 301, keep the query string.
   - Paystack dashboard → webhook URL stays `https://www.baid-x.com/api/paystack-webhook`. Nothing changes.
   - Zend webhook URL: `https://www.baid-x.com/api/webhooks/zend`.

6. **Rollback if anything is wrong.**
   Remove the custom domain from the Worker, then point `www` back at Vercel (CNAME `cname.vercel-dns.com`). Vercel still has the last deployment.

7. **After a week with no problems**, remove the cron from Vercel or delete the Vercel project.
