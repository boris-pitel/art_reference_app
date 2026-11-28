# Frame accounts

Frame's own sign-in uses the existing Painter Reference Supabase project, as requested. Supabase handles passwords, sign-up and recovery email delivery. Frame keeps opaque, hashed server-side session tokens in its local SQLite database; the browser receives only an HttpOnly, SameSite=Lax cookie (Secure on public/tunneled requests). Raw passwords and Supabase tokens are not stored or logged by Frame.

The ignored `data/frame-auth.json` config contains `mode`, the Supabase HTTPS URL, its publishable key, Frame's public HTTPS origin, and a short account-service note. It must never contain a service-role key. Modes:

- Missing config / `cloudflare`: previous Cloudflare identity behavior.
- `hybrid`: Frame sessions work, with verified Cloudflare identity retained during migration.
- `frame`: public app pages and APIs require Frame sessions; Cloudflare identity alone no longer signs people in. Trusted direct loopback access remains the local owner for administration, matching existing behavior. Forwarded/tunnel headers prevent that local exception.

Existing personal data is keyed by normalized email, so verified users recover their old watchlists and categories without moving data. Owner-only downloads, Synology management and theme-review permissions retain the existing owner email check.

The existing Supabase project has mailer_autoconfirm enabled. Frame therefore does **not** treat that timestamp alone as proof of email ownership. First-time Frame account binding requires either a matching, verified prior Cloudflare identity (or trusted local owner context), or an Auth-server-validated token with recent email OTP/magic-link/recovery/invite/signup proof. Password-only Supabase tokens cannot bind a new Frame identity. Subsequent password login must match the stored provider user ID. Password reset through Frame revokes that user's existing Frame sessions.

Endpoints: `/login`, `/account.js`; `/api/auth/config`, `/session`, `/login`, `/register`, `/recover`, `/confirm`, `/reset`, `/logout`. Auth writes require a matching Origin and JSON; request size and login/email limits are bounded. Signup/recovery return to `https://movies.painterreference.com/login`, which must be in Supabase's allowed redirect URLs. Recovery access tokens remain only in page memory, and email callback fragments are removed immediately from the URL.

Transition checklist:

1. Add Frame's exact `/login` URL to the project's redirect allowlist, preserving existing Painter Reference URLs.
2. Load tested server code with config in `hybrid` mode. Existing Cloudflare access remains active.
3. Owner signs in through Frame using existing Painter Reference credentials. Verify a native Frame session and original saved data.
4. Set config to `frame`; verify an unauthenticated forwarded request gets a login redirect/401 and owner cookie remains accepted.
5. Remove/bypass only the Cloudflare Access app gate for movies.painterreference.com. Keep Cloudflare Tunnel and DNS intact. Verify public visitors see Frame's login rather than the Cloudflare form.

Do not remove Cloudflare Access before owner sign-in and native authentication are verified. No new real account or test email was created during automated tests. Seventeen focused tests cover account proof, private sessions, rate limits, prior saved data, account isolation and existing server/download behavior.

Password recovery update (November 16): the shared Painter Reference email template sends a numeric code. Frame now moves Forgot password -> email -> code + new password + repeat password, with an I already have a reset code option and resend path. POST /api/auth/reset-code validates input and rate limits, verifies the recovery OTP with Supabase, checks the returned email, changes the password using only that recovery session, then revokes old Frame sessions and issues a new one. The recovery access token stays server-side. Existing emailed-link resets still work. The UI warns that the password is shared with Painter Reference. Nineteen focused tests pass; live public form verified without sending mail or changing any real password. Screenshot output/frame-reset-code-live.png. Guarded restart script restart-frame-reset-code.ps1 targeted old PID 62904; do not reuse after restart.
