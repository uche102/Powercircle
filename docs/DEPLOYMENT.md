# Production deployment runbook

## Verified state

### Provider-evidence/Testnet-wallet follow-up (2026-12-21)

- The additive migration `20261221000001_provider_evidence_testnet` is checked
  in, but is **not applied to Supabase**. Its checked-in SHA-256 is
  `d60f021246373d3f5df320a201758fb237f9bdc0cef340fd9be1f0968af27ad0`. The
  connector reports only the two existing dashboard records listed below. Do
  not create a history row or run a production write as part of reviewing this
  branch.
- A fresh disposable PostgreSQL database accepted all three checked-in Prisma
  migrations. A separate 39-row legacy-shaped fixture accepted the sequence:
  first two Prisma migrations, legacy rows, then the additive migration.
  Readback returned 39 evidence records, 39 unchanged coverage records, zero
  real-company wallets, and one isolated fictional demo.
- An initial legacy-sequence helper diagnosed history with only the last
  migration directory and therefore emitted a misleading
  `migrationsDirectoryIsBehind` result. Rerunning history diagnosis with the
  complete checked-in migration directory returned no edited or failed
  migrations and no history discrepancy; the three migration records were all
  finished and not rolled back.
- PaymentQuote parity was checked against the migrated disposable database:
  all 17 columns, nullability/defaults, and three indexes match the current
  Prisma model and migrations. The root backend/frontend production build also
  passed during this follow-up.

### Earlier production baseline review

- Pull request: [#8](https://github.com/uche102/Powercircle/pull/8), branch
  `arena/beab3b4c-powercircle`. Do not merge it automatically.
- Supabase project `ngvkliswentffqgngtxr` reported `db`, `pooler`, and `rest`
  as `ACTIVE_HEALTHY` during this review.
- The Supabase dashboard migration history contains:
  - `20261222080339 / powercircle_baseline_20261220000000`
  - `20261222080351 / powercircle_ngn_quotes_20261221000000`
  These are dashboard migration records, not Prisma migration directory IDs.
- Initially, `public._prisma_migrations` was **not present** in Supabase. Supabase
  had 18 public tables and 167 public columns, so no production Prisma
  applied-status or checksum row could be verified at that point.
- After the approved history-only baseline, `public._prisma_migrations` exists
  with exactly two rows. Both are finished, not rolled back, have
  `applied_steps_count = 1`, and match the checked-in SHA-256 values below. The
  write used the locally verified SQL-equivalent transaction through the
  Supabase connector because no direct database URL/CLI connection was
  available. No application-table DDL was performed; the application schema
  fingerprint remained `363aab2d9e514403c6a4a0a2ee4f117e`.
- The checked-in migration SHA-256 values are:
  - `20261220000000_init`:
    `e33b6651ed1a31b2d02a607c84e246e2d7fb6512130071d9708fd03a4ef269cb`
  - `20261221000000_add_ngn_quotes`:
    `615f78f6e4c5750f45e89c10aec6a63f85cb995d2a1c1ce82d2f46195d00dbd3`
- A read-only normalized schema comparison used `docs/prisma-schema-parity.sql`.
  It ignores only PostgreSQL-generated numeric `NOT NULL` constraint names,
  whose values contain table OIDs. Supabase, a manually migrated disposable
  database, and a fresh Prisma deploy all returned **378 objects** with
  normalized fingerprint **`363aab2d9e514403c6a4a0a2ee4f117e`**. All 18 table
  column/index fingerprints and all 18 normalized constraint fingerprints also
  matched individually.
- On a disposable database with both schemas applied manually but no Prisma
  history, deployment was rejected with `P3005`. After marking the two migrations
  applied with Prisma's engine, the history rows had the exact SHA-256 values
  above, finished timestamps, and no rollback timestamps. A subsequent deploy
  applied zero migrations and diagnosis reported no edited or failed migrations.
  A fresh deploy applied both migrations with a clean diagnosis.
- The corrected clean Render sequence (`npm ci && npm run build:production`)
  passed with development dependencies included under `NODE_ENV=production`.
  The ordinary clean offline `npm run build` also passed without Prisma
  generation. Backend/frontend typechecks and **75 backend + 29 frontend tests**
  passed, as did the production build.
- An unreachable configured database caused startup to exit with the intentional
  fail-closed connectivity error. A disposable local API smoke verified
  provider/plan/request/payment CRUD, NGN quote creation/retrieval, exact decimal
  payment history, and persistence across an API restart; it did not call
  Horizon or submit a transaction.
- The schema, build, and API smoke results were local/disposable except for the
  explicitly approved Supabase history-only transaction described above. **No
  application-table DDL, production deploy, real Stellar transaction, or account
  funding was performed.**

## Hackathon authentication and shared Testnet payment changes (2026-12-21)

- The sign-in error came from the demo-role buttons shown unconditionally on the
  production sign-in page. The API deliberately returns 404 for `/auth/demo/:role`
  whenever `DATABASE_URL` selects PostgreSQL. Production sign-in and registration
  use the independent `/auth/login` and `/auth/register` endpoints; passwords
  remain hashed and PostgreSQL-backed. Demo buttons now appear only in Vite
  development builds. Public registration remains consumer/provider only; do not
  create an admin through that endpoint.
- PaymentQuotes already persist source and destination, and Payment rows already
  snapshot both. The shared recipient is therefore server-selected and saved
  into each quote/payment without a schema change. Backend preparation and XDR
  validation require exact source/destination, amount, memo and Testnet network;
  Horizon remains the canonical verification source. A frontend-supplied
  destination is rejected. `STELLAR_TESTNET_DEMO_RECEIVER` is restricted to the
  exact public key in the table below; no private key is used by the application.
- All eligible provider-associated demonstrations use that PowerCircle recipient,
  not provider wallets. Existing availability, PowerCircle verification and
  confirmed plan-price checks remain unchanged; none of the six real company
  records is promoted to available/verified by this change. The explicit UI
  disclosure is: “Testnet demonstration: payments to providers currently go to
  PowerCircle's shared demonstration wallet. No real electricity provider
  receives these funds.” These are not provider receipts, subscriptions,
  electricity delivery or NGN settlement.
- No production migration, data write, production deploy, merge, or real wallet
  transaction is authorized or claimed by this change. Vercel may create an
  automatic PR preview deployment; it is not a production deployment. VARIAL use still requires the
  consumer to connect and fund a Testnet wallet, review the backend-prepared
  transaction, approve signing in VARIAL, then submit and wait for canonical
  Horizon verification. Signing alone does not establish success.

## Render web service

There is no checked-in `render.yaml`; configure the existing service or create a
new Web Service in the Render dashboard. Use these settings:

| Setting | Value |
| --- | --- |
| Repository | `uche102/Powercircle` |
| Branch for PR verification | `arena/beab3b4c-powercircle` |
| Production branch | `main`, only after the PR is reviewed and merged manually |
| Root directory | `backend` |
| Build command | `npm ci && npm run build:production` |
| Start command | `npm start` |
| Port | `10000` (Render's Node default; `PORT=10000` may be set explicitly) |

`build:production` runs `prisma generate` before TypeScript compilation because
the generated Prisma Client is intentionally gitignored. Keep the ordinary
`npm run build` script unchanged for offline/demo builds. `backend/.npmrc` sets
`include=dev`, so `npm ci` retains Prisma and TypeScript build dependencies even
when Render supplies `NODE_ENV=production` during a build. Render supplies
`NODE_ENV=production` at runtime automatically; an explicit value is optional,
not a substitute for the build settings above.

Do **not** put `prisma migrate deploy`, `prisma migrate reset`, or `db push` in the
Render build command. Build generation does not apply migrations.

## Environment variables

Enter values in the Render dashboard's Environment variables / Secret files
section. Database URLs, `AUTH_SECRET`, and any operator secret must not be
committed or printed. The values below are exact non-secret settings or explicit
instructions; they are not a claim that the existing Render dashboard already
contains them.

### Render backend

| Variable | Required? | Value / instruction |
| --- | --- | --- |
| `DATABASE_URL` | Yes for persistent production | **Secret:** full Supabase transaction-pooler PostgreSQL URL. Runtime only; never a `VITE_` variable. |
| `DIRECT_URL` | For CLI migrations when URLs differ | **Secret:** full Supabase direct PostgreSQL URL (db host, normally port `5432`). `prisma.config.ts` prefers this for CLI operations; the runtime adapter uses only `DATABASE_URL`. |
| `AUTH_SECRET` | Yes in production/PostgreSQL mode | **Secret:** generate a random value of at least 32 characters. No repository value exists. |
| `CORS_ORIGIN` | Yes for the separate Vercel frontend | `https://powercircle.vercel.app,https://powercircle-uche102s-projects.vercel.app,https://powercircle-git-main-uche102s-projects.vercel.app,https://powercircle-git-arena-beab3b4c-powercircle-uche102s-projects.vercel.app` |
| `PORT` | Optional | `10000`; Render also defaults to this port. |
| `NODE_ENV` | Optional at runtime | `production`; Render supplies it at runtime automatically. |
| `STELLAR_NETWORK` | For Testnet payments | `testnet` |
| `STELLAR_HORIZON_URL` | For Testnet payments | `https://horizon-testnet.stellar.org` |
| `STELLAR_NETWORK_PASSPHRASE` | For Testnet payments | `Test SDF Network ; September 2015` |
| `STELLAR_TESTNET_DEMO_RECEIVER` | Optional (defaults to the exact address shown) | `GD2TT34PIOZN25CHPVA2JNU5UKHDTS2SA6T4K6KXJTLPCGBRX347JZB2` — if set, the backend requires this exact valid public key and only enables the route on Testnet. No secret key is needed or accepted. |
| `NGN_PER_XLM` | For the quotation demonstration | `1500.00` — demonstration rate only, not a live exchange or redemption guarantee. |
| `NGN_QUOTE_TTL_MS` | Optional quotation setting | `300000` (five minutes; valid range is positive and at most one day). |
| `DEMO_NGN_PER_XLM` | Optional legacy fallback | Same demonstration rate as `NGN_PER_XLM` only if the legacy fallback is needed; `NGN_PER_XLM` takes precedence. |
| `SOROBAN_RPC_TIMEOUT_MS` | Optional Soroban setting | `15000` |
| `STELLAR_RPC_URL` | Optional Soroban reads/reconciliation | `https://soroban-testnet.stellar.org` |
| `SOROBAN_CONTRACT_ID` | Optional Soroban adapter | A verified deployed **Testnet** contract ID; no contract ID is currently available, so do not invent one. |
| `SOROBAN_OPERATOR_PUBLIC_KEY` | Optional Soroban identity | An authorized Testnet public key; public-key-only configuration cannot authorize writes. |
| `SOROBAN_OPERATOR_SECRET` | Only if authorized backend writes are required | **Secret:** an authorized Testnet secret key in Render's secret manager. Do not set it for read-only checks and never put it in the frontend. |

`API_PROXY_TARGET` is only for local Vite development and is not a Render
production variable. The backend binds to `0.0.0.0`.

### Vercel frontend (separate service)

The connected Vercel project is `powercircle`, with root directory `frontend` and
production alias `https://powercircle.vercel.app`. Set or confirm:

```text
VITE_API_BASE_URL=https://powercircle-api.onrender.com/api
```

The value must include `/api`. Do not put `DATABASE_URL`, `DIRECT_URL`,
`AUTH_SECRET`, or wallet secrets in Vercel. The existing stored Vercel value was
not decrypted during this review; confirm it in the dashboard. Add any custom or
new preview origin to `CORS_ORIGIN` explicitly rather than guessing a URL.

## Safe Supabase migration procedure

**Current project:** the two approved baseline/quote history rows have been
applied and read back. The additive migration
`20261221000001_provider_evidence_testnet` is not present in Supabase history
and has not been applied to application tables. Do **not** rerun `migrate
resolve` for the first two migrations, and do not mark the additive migration
applied. After review/approval and backup, `migrate deploy` should apply the
third migration normally; the actual production Prisma CLI status/deploy check
still requires direct database access.

### Procedure for a future or unbaselined database

1. Confirm the target database, take a backup, pause application deploys, and
   ensure no failed/rolled-back Prisma migration rows are being hidden. Use the
   direct URL in `DIRECT_URL`; never paste its value into documentation or shell
   history.
2. Run `docs/prisma-schema-parity.sql` against the target and against a fresh
   local database built from the migration level being reviewed. The current
   Supabase schema is intentionally still at the baseline/quote level, while
   the checked-in Prisma schema includes the unapplied third migration; a
   current-schema fingerprint mismatch is expected until the additive migration
   is reviewed and applied. Stop on any unexplained difference. Also inspect
   `public._prisma_migrations` if it exists; do not update or delete existing
   rows to make a mismatch disappear.
3. In an environment with Prisma engine access, from `backend`, with `DIRECT_URL`
   supplied through the secret environment, inspect status:

   ```bash
   npx prisma migrate status
   ```

4. Only for a database whose baseline and quote schema were already applied
   manually but whose Prisma history is absent, and only after independent
   schema/checksum review, record those two historical migrations without
   executing their SQL:

   ```bash
   npx prisma migrate resolve --applied 20261220000000_init
   npx prisma migrate resolve --applied 20261221000000_add_ngn_quotes
   npx prisma migrate status
   ```

   Do not rerun this on the current Supabase project: both history rows already
   exist. Do not resolve/mark `20261221000001_provider_evidence_testnet` as
   applied; it has not been run on Supabase.

5. After the additive migration is reviewed, the target schema verified, a
   backup taken, and deployment explicitly approved, run
   `npx prisma migrate deploy`. On Supabase this should apply the third
   migration. Stop on any attempt to reapply either historical migration,
   drift/checksum mismatch, or reset request. Never use `migrate reset`,
   `db push --force-reset`, table drops, or manual checksum edits to bypass the
   check.

The procedure and the SQL-equivalent history transaction were verified on
disposable PostgreSQL databases with Prisma 7.10.1's schema engine: the exact
checksums were retained, the subsequent deploy applied zero migrations, and
diagnosis reported no edited or failed migrations. The sandbox's native Prisma
CLI engine download was blocked, so the actual production CLI commands remain a
manual step in an environment with engine access.

## Deployed verification and remaining blockers

After the approved migration and Render deployment, verify `/` and
`/api/health`, then exercise registration/login, provider/plan/request/payment
CRUD, NGN quote create/retrieve, XLM preparation, and payment history across a
Render restart. Use disposable records and clean them up. A configured but
unreachable `DATABASE_URL` must prevent startup rather than silently select the
demo store.

Still unverified or blocked:

- No Render connector/dashboard access was available to inspect actual service
  settings, environment values, build logs, or restart the deployed service.
- Requests to `https://powercircle-api.onrender.com/` and `/api/health` failed
  from this environment; deployed database connectivity and CRUD therefore
  remain unverified.
- Supabase Prisma history rows were created and checksum-verified by readback,
  but the actual Prisma CLI `migrate status` and zero-migration `migrate deploy`
  check still need a direct connection and were not executed here.
- No real Stellar transaction, wallet funding, live Horizon verification, or
  Soroban contract deployment was performed. Contract compilation/live Testnet
  evidence remains a hackathon blocker as described in
  `docs/HACKATHON_TESTNET_REPORT.md`.
- The demonstration `NGN_PER_XLM` rate must be replaced with a reliable pricing
  integration before claiming real naira conversion or settlement.

## Production authentication incident follow-up

Read-only checks after PR #10 merged established:

- Vercel's current production deployment is commit
  `22cc67d6c23a49fd5877b73dee9542cb02158324` (PR #10 merge commit, READY).
  Its configured `VITE_API_BASE_URL` resolves to
  `https://powercircle-api.onrender.com/api`.
- Render service version and request logs could not be inspected: Render is not
  available as a connected connector in this session, and the API endpoint was
  unreachable from the sandbox. Do not claim the Render commit or exact runtime
  stack trace from these checks.
- Supabase has only the init and NGN-quote Prisma migration records. The
  `20261221000001_provider_evidence_testnet` migration is unapplied. Read-only
  schema inspection confirms its new `ProviderProfile` columns and
  `ProviderProjectEvidence` table are absent. The merged Prisma code's broad
  `providerProfile: true` auth include and provider/evidence reads can therefore
  issue queries against columns/tables that do not exist (Prisma missing-column /
  missing-table failures). This is a confirmed schema/version incompatibility;
  the exact exception for the user's request still requires Render logs.
- The production database has one `CONSUMER` with a structurally valid scrypt
  hash and six `PROVIDER` rows without password hashes. No raw hashes or account
  emails were returned. The email in the browser report was not supplied, so the
  one consumer row cannot be conclusively matched to the reported account; a
  matching password also cannot be confirmed without the password itself.
- Authentication lookups now select only stable identity/profile fields and no
  longer select every newer provider column. Session middleware distinguishes
  invalid JWTs (401) from database failures (sanitized 500). This lets sign-in
  and `/auth/me` avoid the unapplied provider migration; provider/evidence
  resources still require the migration to be approved and applied before those
  routes are compatible with the merged Prisma schema.

No migration, production data change, password reset, or deploy was performed.
