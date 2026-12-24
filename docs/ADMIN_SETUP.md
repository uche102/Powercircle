# Initial administrator setup

The `/admin` workspace is already implemented and protected by server-side role checks. Public registration intentionally offers only consumer and provider roles. The demo administrator is fictional and exists only in in-memory demo mode; it is not a production login.

## Provision the first production administrator

This bootstrap is available only when the API is connected to PostgreSQL. It creates one administrator, and the database transaction serializes simultaneous attempts. Once any admin exists, additional calls are rejected. There is no public admin signup and no admin password or setup token is committed to the repository.

1. Deploy the backend with PostgreSQL configured and all database migrations applied. Confirm the API is reachable through HTTPS.
2. Generate a high-entropy one-time setup token on a trusted machine, for example `openssl rand -hex 32`. In the backend deployment's secret/environment settings, set:
   - `ADMIN_SETUP_TOKEN` to that generated value.
   - `ADMIN_SETUP_EMAIL` to the exact email address for the person who will administer the site.
3. Open `https://<your-frontend-host>/admin/setup` and fill in the first administrator's name, a new password of at least 12 characters, and the one-time `ADMIN_SETUP_TOKEN`. This public setup form does not require signing in; the administrator email is taken from `ADMIN_SETUP_EMAIL`. Do not use `/provider-owner/setup` for this—the provider-owner flow requires the separate `PROVIDER_OWNER_SETUP_TOKEN`. The API endpoint accepts POST requests, so opening `/api/auth/admin/setup` directly in a browser address bar is not the setup form and may return an authentication error. Alternatively, from a trusted Ubuntu terminal, use the prompt-based request below; both secret prompts suppress terminal echo. Do not put either secret directly in the shell command or source control.

```bash
export POWERCIRCLE_API_URL='https://YOUR-API-HOST/api'
read -rsp 'One-time setup token: ' ADMIN_SETUP_TOKEN; echo; export ADMIN_SETUP_TOKEN
read -rsp 'New admin password (12+ characters): ' ADMIN_PASSWORD; echo; export ADMIN_PASSWORD
export ADMIN_NAME='PowerCircle Administrator'
node --input-type=module <<'NODE'
const response = await fetch(`${process.env.POWERCIRCLE_API_URL}/auth/admin/setup`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    name: process.env.ADMIN_NAME,
    password: process.env.ADMIN_PASSWORD,
    setupToken: process.env.ADMIN_SETUP_TOKEN,
  }),
});
const result = await response.json();
console.log(`HTTP ${response.status}`, result);
if (!response.ok) process.exitCode = 1;
NODE
unset ADMIN_SETUP_TOKEN ADMIN_PASSWORD ADMIN_NAME
```

4. After a `201` response, immediately remove `ADMIN_SETUP_TOKEN` from the backend deployment environment and redeploy/restart the API. Keep `ADMIN_SETUP_EMAIL` configured only if desired; the setup endpoint is unusable without the token and is permanently closed once the first admin exists.
5. Sign in at the regular site sign-in page using the configured email and password. The server will direct the admin to `/admin`. Store credentials in an approved password manager. Never share a session token or password in chat.

The endpoint is `POST /api/auth/admin/setup` and accepts only `name`, `password`, and `setupToken`; it takes the email from the server-side `ADMIN_SETUP_EMAIL`, not from the request. It returns the created user's safe profile and does not issue a session token. Errors include `503` if PostgreSQL or setup configuration is unavailable, `403` for an invalid token, `409` if an administrator already exists, and `400` for invalid input. A retry after a successful creation will return `409`; use normal sign-in instead. The endpoint is bootstrap-only, not a recovery or admin-invitation mechanism. If all admins are locked out, recover access through an authorized, audited database operator procedure—do not reopen public signup or expose database credentials.

Use HTTPS and a trusted terminal; the setup token and new password travel in the request body. The token is compared in constant time, is not stored in the database, and the password is hashed with the application's normal password hasher. The email remains unique under normal database constraints, and the first-admin creation and audit event run in one transaction.
