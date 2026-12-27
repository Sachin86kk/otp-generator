# Pinpost on Cloudflare Workers

[Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/Sachin86kk/otp-generator)

For the existing repo, import Sachin86kk/otp-generator in Workers & Pages, branch main, root directory, Worker name otp-generator, no build step, deploy command `npx wrangler@4 deploy`. Use a new D1 database named pinpost-otp-v2 bound as DB. Wrangler supports automatic provisioning. If prompted select a new dedicated database. The first API request initializes tables. The hourly cron removes expired entries.

## Website

Set BREVO_API_KEY and OTP_FROM as encrypted Worker secrets. Use a Brevo v3 API key and a sender address verified in the same account. The website requires both and never returns a preview code. The local Python sandbox remains available for offline development. A provider acceptance response is not proof of inbox delivery.

For a separate server integration set OTP_API_KEY to a random secret of at least 32 characters. Optionally set OTP_PEPPER to a separate random secret of at least 32 characters. Otherwise the Worker derives a domain-separated signing key from the Brevo credential. Rotating keys can invalidate outstanding codes.

Use the README curl examples with your Worker HTTPS URL from a trusted backend. Accept only verified true, mode email and the expected email from a server-side request tied to the pending session. Browser challenges use web-email and cannot verify private API challenges.

Public limits are 10 valid send requests per network address per hour, 5 per recipient per hour and 30 overall per hour. A shared cap limits provider attempts to 200 per 24-hour window. The private API allows 100 per hour and 10 per address per hour. Failed sends count. Add Turnstile before broad promotion. D1 retains recipient addresses until hourly cleanup after the five-minute expiry. Resend cooldown is 30 seconds. Five incorrect codes invalidate a challenge.

Run node --experimental-strip-types test-cloud.mjs on Node 24 for local SQLite tests with mocked email delivery.
