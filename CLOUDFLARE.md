# Pinpost on Cloudflare Workers

[Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/Sachin86kk/otp-generator)

For the existing repo, import Sachin86kk/otp-generator in Workers & Pages, branch main, root directory, Worker name otp-generator, no build step, deploy command `npx wrangler@4 deploy`. Use a new D1 database named pinpost-otp-v2 bound as DB. Wrangler supports automatic provisioning. If prompted select a new dedicated database. The first API request initializes tables. The hourly cron removes expired entries.

The public homepage is always a simulation. Try a fictional address and check the test inbox. A sandbox success returns simulated true and verified false. Do not enter personal data. The Python server remains local only.

## Optional private email API

Set separate Worker secrets OTP_API_KEY and OTP_PEPPER (generate each independently with `openssl rand -hex 32`), BREVO_API_KEY and OTP_FROM (verified sender address). Never commit credentials or send them to the browser. Real delivery is disabled without configuration. Brevo has separate quotas and terms.

Use the README curl examples with your HTTPS Worker URL from a trusted backend. Use Content-Type application/json with a Content-Length of up to 2048 bytes. Only accept a 200 response with mode email, verified true and the expected email tied to the pending login. Never trust verification results supplied by a client. The Worker has no account or login system.

Codes last five minutes with five attempts. A successful resend replaces the prior challenge. The public demo limits sends by IP and email together. Real email limits sends per address. Each has a 30-second cooldown and 10 sends per hour per subject. Global hourly caps are 200 demo and 100 email sends. Failed deliveries count. D1 stores email addresses for real challenges until cleanup. Public demo traffic can consume free quotas. Add bot protection before promoting widely.

## Tests

Run `node --experimental-strip-types test-cloud.mjs` on Node 24 for local SQLite tests with mocked delivery. Use `npx wrangler@4 dev` for local Worker preview. Check the deployed homepage, resend cooldown and single-use verification separately after deployment.
