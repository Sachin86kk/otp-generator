# Pinpost

Standalone local email OTP playground and JSON API. Python 3.10+ with no external packages.

## Try it

Run `python3 server.py` and open http://127.0.0.1:8080 in your browser.
Enter demo@example.com, select **Send code**, then **Use this code** and **Verify code**.
Sandbox mode displays the code and cannot establish email ownership. Never use it for login.
Run `python3 -m unittest -v` for the offline tests.

## Real email

Set OTP_MODE=smtp and configure SMTP_HOST, SMTP_USER, SMTP_PASSWORD and SMTP_FROM in your process environment. Use a verified sender and an SMTP server with implicit TLS (SMTP_PORT defaults to 465). Restart the server. No phone pairing is needed. Keep credentials outside the repository. This app does not load .env files.

## Local backend API

Before starting the server, set OTP_API_KEY to a random secret, for example with
`export OTP_API_KEY="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"`.
Use the same environment in your backend. Never expose this key to frontend code.

```sh
curl http://127.0.0.1:8080/v1/send -H "Authorization: Bearer $OTP_API_KEY" -H 'Content-Type: application/json' -d '{"email":"demo@example.com"}'
curl http://127.0.0.1:8080/v1/verify -H "Authorization: Bearer $OTP_API_KEY" -H 'Content-Type: application/json' -d '{"id":"REPLACE_WITH_ID","code":"123456"}'
```

Send returns id, mode, expiresIn and resendIn. Only sandbox includes preview.
Keep the id bound to the pending session and original email on your backend.
Verification returns verified, email and mode on success. Check all three against the intended request and require smtp mode for actual email verification.
Errors include 400 invalid input, 403 denied, 410 inactive challenge, 429 throttled and 502 mail failure.

Codes expire after 5 minutes or 5 failed attempts. Resend after 30 seconds replaces the previous challenge. Limits are 10 sends per address and 100 overall per hour.

## Scope

Single trusted local machine only. The interactive dashboard has local access without a bearer token. Never expose it through a tunnel or proxy. State and limits reset on restart. SMTP delivery serializes requests. Before public hosting, separate the dashboard, enforce authentication and TLS, add durable shared rate limits and atomic challenge storage, and use a production HTTP server. No user accounts, SMS, WhatsApp or shop integration are included.
