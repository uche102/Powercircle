# PowerCircle

PowerCircle is a **household energy-planning loop**. It helps people understand estimated appliance use, try what-if changes to a plan, compare it with total household meter readings when available, and update the plan over time—all without an account.

> **Current product state:** public provider discovery, consumer/provider accounts, and all payment flows are paused. Legacy provider, wallet, Stellar and Soroban code and private reviewer tooling remain in the repository, but public marketplace and payment URLs redirect to the Energy Planner. Backend marketplace/account/payment APIs are disabled by default; payment mutations return HTTP 503 unless explicitly enabled with `PAYMENT_FLOWS_ENABLED=true`. No payment is available in the current public product.
>
> Planner figures are estimates from user-provided inputs, not live appliance measurements, live tariffs, guaranteed supply, or engineering-grade equipment sizing. Provider verification is not regulatory licensing.

## Problem and solution

Households need a practical way to understand where their electricity goes and make plans they can revisit. PowerCircle provides an anonymous browser-based loop: build an appliance-use estimate, explore what-if changes, optionally compare against total household meter readings, and revise the plan as routines change. It also offers user-entered tariff calculations and rough backup-planning estimates.

## Key features

- Common appliance presets with beginner-friendly starting wattage and usage estimates, plus editable wattage, hours and quantity.
- Custom appliances start with a blank name and unknown wattage; the planner guides users to the rating label/manual and excludes the item from totals until watts are entered. Old untouched 100 W placeholders are migrated to unknown instead of treated as real values.
- A contextual next-step prompt highlights the largest modeled appliance estimate for review; it is not a measurement or promise of savings.
- Optional Stellar Testnet plan anchoring: the connected user signs one low-fee Manage Data operation containing a salted SHA-256 fingerprint, not raw appliance or meter data. No payments or token transfers are part of this feature.
- Household meter comparison using two readings and the number of days between them.
- User-entered tariff only; no live rate is fetched or assumed.
- Rough solar and battery starting points with assumptions and installer caveats.
- Browser-local planner data; no account required and no planner data sent to PowerCircle.
- Restricted internal reviewer sign-in remains separate from the public planner.
- Provider discovery and payment features are paused; the plan anchor does not process payments or send assets.

### Stellar Testnet plan anchor

A user can optionally connect VARIAL on Testnet and anchor the current plan's salted SHA-256 fingerprint using a single Stellar `Manage Data` operation. The transaction stores only the 64-character fingerprint under `powercircle:plan`; appliance entries, tariff and meter readings remain in browser storage. The wallet address and fingerprint transaction are public. An optional Word document (`.docx`) includes the salt needed to verify a plan later, so users should keep it private and backed up with the matching plan. Losing the salt means the commitment cannot be independently checked against that plan.

PowerCircle requests the minimum base fee of **100 stroops (0.00001 XLM)** for one operation; the network may reject it if fee conditions change. Adding the data entry for the first time can increase the account's minimum reserve by **0.5 XLM**; this reserve is not spent as a fee, and subsequent updates reuse the same entry. Only Testnet is supported. This feature does not make a payment or transfer any token.

Use an unlocked VARIAL wallet on Stellar Testnet with enough Testnet XLM for its fee and any first-entry reserve. After anchoring, open the returned Stellar Expert Testnet transaction link and verify the `Manage Data` operation, account, and fingerprint. Planner use never requires wallet access.

## Architecture

| Layer | Technology | Purpose |
| --- | --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS | Public household planner and restricted internal reviewer UI |
| API | Node.js, Express, TypeScript, Zod | Validated REST API, authentication, authorization and workflow rules |
| Database | Prisma 7, PostgreSQL, `PrismaPg` | Production persistence and relational constraints |
| Local preview | Explicit in-memory demo repository | Complete workflow without requiring a database; resets on API restart |
| Payments | Stellar Testnet, Horizon, VARIAL | Legacy payment implementation; paused by default and not exposed publicly |
| Smart contract | Soroban/Rust | Purchase-request and payment-reference audit layer |

The repository interface keeps business rules independent of persistence. Set `DATABASE_URL` to use PostgreSQL; leave it unset for the labelled demo store.

## Quick start (demo mode)

Requirements: Node.js 22+ and npm.

```bash
npm install --prefix backend
npm install --prefix frontend
npm run dev:api
# In another terminal:
npm run dev:web
```

Open the Vite URL (port `5173`). The frontend calls relative `/api` URLs; Vite proxies them to the API on port `3001`. Both servers bind to `0.0.0.0` for preview environments.

Open `/` or `/energy-planner`; no account is required. The planner keeps appliance data in the current browser and does not send it to the API. Internal reviewers use the separate, restricted `/internal/signin` route.

## PostgreSQL setup

Copy `backend/.env.example` to `backend/.env`, set a strong `AUTH_SECRET`, and set `DATABASE_URL` to the PostgreSQL connection string used by the API. For Supabase, use the transaction pooler URL for runtime traffic. Optionally set `DIRECT_URL` to the direct database URL for Prisma CLI migrations and introspection; Prisma 7 prefers `DIRECT_URL` when it is present. Then, from `backend`:

```bash
npm install
npx prisma generate
npx prisma migrate deploy   # apply all checked-in migrations to a fresh database
npm run dev
```

Prisma 7 uses the generated client in `src/generated/prisma` and the `@prisma/adapter-pg` driver adapter. Generated files are intentionally ignored. If your environment cannot download Prisma's schema engine, generation must be run in a normal development/CI environment with access to Prisma's engine distribution; the in-memory demo remains available without it.

The database still contains legacy provider, request, subscription, payment, Stellar/Soroban, review and audit models for internal administration and future product decisions. Public provider discovery is paused. Payment-mutating APIs return HTTP 503 by default; records and models are retained, not deleted. No production database reset or migration is part of this product direction.

## Production deployment

PowerCircle is a **two-service application**: a static Vite frontend and a Node/Express API. A single static frontend deployment cannot provide the API by itself.

1. Deploy the API as a Node service with `DATABASE_URL` set for PostgreSQL, or leave it unset only for the explicitly labelled, non-persistent in-memory demo. Set a random `AUTH_SECRET` of at least 32 characters in production/PostgreSQL mode. Set `CORS_ORIGIN` to the exact frontend origin(s) when the services use different origins. On Render, put database credentials in the backend service's secret environment variables, never in frontend `VITE_` variables or source files. The API now performs a `SELECT 1` connectivity check before listening; a configured but unreachable database prevents startup instead of silently enabling demo persistence.
2. Generate and review the Prisma client and apply migrations only in an authorized environment with Prisma engine access and a PostgreSQL database. Set `DIRECT_URL` for CLI operations when using separate pooled runtime and direct migration connections; otherwise the CLI uses `DATABASE_URL`. The checked-in sequence is `20261220000000_init`, `20261221000000_add_ngn_quotes`, `20261221000001_provider_evidence_testnet`, and `20261222000000_shared_wallets`. On an empty application database, the final migration creates one shared provider account, seeds six reviewed company listings with seven services, 39 service areas and evidence rows, and cleans up only the exact legacy synthetic Testnet demo rows inserted by the preceding historical migration; the resulting database has no demo/login users, plans or payments. The sequence was validated against a disposable PostgreSQL-compatible PGlite database; it has not been applied to Supabase. This sequence is intended for an empty application schema, not for an in-place production upgrade with existing provider IDs. Supabase’s migration history and Prisma’s `_prisma_migrations` table are separate records; do not fabricate migration records or run a production migration before the separately approved reset/rebuild plan. See [the deployment runbook](docs/DEPLOYMENT.md) for migration-history requirements.
3. Build both applications. The normal offline/demo build is `npm run build`. For a PostgreSQL production build, use `npm run build:production`, which runs Prisma generation before compiling the backend and then builds the frontend. The Render backend build command is `npm ci && npm run build:production` with root directory `backend`; see [the deployment runbook](docs/DEPLOYMENT.md).
4. Start the API with `npm --prefix backend start` after the production build. The frontend can be hosted separately; set `VITE_API_BASE_URL` to the full API base URL including `/api`, for example `https://api.example.com/api` (the connected Vercel project’s intended value is `https://powercircle-api.onrender.com/api`). Leave it unset when the web host rewrites same-origin `/api` requests to the API.

| Variable | Required | Purpose |
| --- | --- | --- |
| `AUTH_SECRET` | Production/PostgreSQL | Stable signing secret for bearer sessions; minimum 32 characters |
| `PROVIDER_OWNER_SETUP_TOKEN` | One-time owner provisioning | Out-of-band, high-entropy, single-use setup token; unset immediately after account claim |
| `DATABASE_URL` | PostgreSQL mode | Runtime PostgreSQL connection string; unset selects the labelled non-persistent demo mode |
| `DIRECT_URL` | Optional for Prisma CLI | Direct migration/introspection connection string; takes precedence over `DATABASE_URL` in `prisma.config.ts`, never used by the runtime adapter |
| `CORS_ORIGIN` | Cross-origin frontend/API | Comma-separated exact frontend origins |
| `PUBLIC_MARKETPLACE_ENABLED` | Optional; defaults to `false` | Explicitly enable public provider listing/stat APIs |
| `PUBLIC_USER_ACCOUNTS_ENABLED` | Optional; defaults to `false` | Explicitly enable consumer/provider registration, demo login, and non-admin sign-in |
| `PAYMENT_FLOWS_ENABLED` | Optional; defaults to `false` | Explicitly enable legacy payment mutation routes and the background payment reconciler; keep unset/false while payments are paused |
| `VITE_API_BASE_URL` | Separate API origin | Full frontend API base URL, including `/api` |
| `PORT` | Optional | API listen port; defaults to `3001` |
| `API_PROXY_TARGET` | Local development only | Vite `/api` proxy target |
| `STELLAR_NETWORK`, `STELLAR_HORIZON_URL`, `STELLAR_NETWORK_PASSPHRASE` | Optional Testnet payments | Testnet-only Horizon configuration |
| `STELLAR_TESTNET_DEMO_RECEIVER` | Optional Testnet payments | Backend-only public Stellar address shared by provider listings; defaults to the built-in demo recipient and is displayed for confirmation before signing |
| `NGN_PER_XLM` | Optional quotation demo | Backend-only demonstration NGN-per-XLM rate; replace with a reliable pricing API before real conversion |
| `NGN_QUOTE_TTL_MS` | Optional quotation demo | Quote lifetime in milliseconds; defaults to 300000 (five minutes), maximum one day |
| `DEMO_NGN_PER_XLM` | Optional legacy quotation fallback | Demonstration rate used only when `NGN_PER_XLM` is unset |
| `STELLAR_RPC_URL`, `SOROBAN_CONTRACT_ID` | Optional Soroban reads/reconciliation | Deployed Testnet contract and RPC endpoint |
| `SOROBAN_RPC_TIMEOUT_MS` | Optional Soroban setting | RPC timeout in milliseconds; defaults to 15000 |
| `SOROBAN_OPERATOR_PUBLIC_KEY`, `SOROBAN_OPERATOR_SECRET` | Optional Soroban writes | Authorized backend identity; keep the secret in a secret manager |

Provider-owner setup, consumer/provider account workspaces, and payment flows are not part of the current public product. Provider records and reviewer tools remain in the backend for internal administration; public provider setup URLs redirect to the Energy Planner. Keep any account provisioning secrets backend-only.

## Current public experience

The homepage leads into the Energy Planner. Visitors can estimate appliance use, compare household meter readings, optionally enter their own tariff, and review rough solar/battery estimates. The planner is not live monitoring, does not fetch tariffs, does not sell equipment or electricity, and makes no payment requests. Marketplace, provider profile, account, dashboard, request, subscription and payment URLs redirect to `/energy-planner`. Public provider listing and account APIs are disabled by default, and consumer/provider sign-in is rejected; admin reviewer sign-in remains available.

The internal reviewer area remains available at `/internal/signin` and `/internal/review`; there is no public admin registration. Reviewer tools are separate from the household planner.

## Paused payment implementation

Marketplace and consumer/provider account APIs are disabled by default (`PUBLIC_MARKETPLACE_ENABLED=true` and `PUBLIC_USER_ACCOUNTS_ENABLED=true` would explicitly re-enable them). Payment-mutating routes are disabled unless `PAYMENT_FLOWS_ENABLED=true`. While paused, payment creation, quote/estimate, submission, reconciliation and Soroban payment mutations return HTTP 503; read-only payment history endpoints remain available to authorized API users. The background Horizon payment reconciler does not start while the payment flag is off. The public `/auth/register` browser endpoint redirects to the planner, non-admin login is rejected, and admin reviewer sign-in remains available.

The Stellar and VARIAL implementation and its tests remain as legacy code for a possible future transaction flow. Do not describe Stellar as a current public feature or turn the flag on until there is a real, clearly specified transaction and fulfillment flow. Payment enablement is a backend configuration change and requires redeploying the API.

## Soroban contract

`contracts/powercircle-payments` contains Rust source for recording purchase requests, selected plan references, authorized lifecycle transitions, immutable payment references, transaction hashes and events. It is an audit layer, not a token-transfer or delivery contract. See the contract README for state/authorization rules and [`docs/SOROBAN_TESTNET_DEPLOYMENT.md`](docs/SOROBAN_TESTNET_DEPLOYMENT.md) for a step-by-step Testnet-only build, deploy, verification, and optional backend configuration guide.

The contract source includes tests for authorization, lifecycle and payment transitions, replay and idempotency. The backend adapter and contract remain legacy implementation only: payment mutation routes are paused by default, and the public planner does not load wallet or Soroban workflows. **Contract compilation and deployment are not claimed until actually run with a compatible toolchain.** No real Testnet transaction or independent real-transaction verification is claimed by the repository's offline tests.

## Verification and regulation

Provider verification documents remain available only to authorized reviewers at `/internal/review`. The private reviewer area is retained for existing provider records and confidential documents; there is no public provider signup or public provider discovery in the current product. **Verified (platform)** means supporting information was reviewed by PowerCircle; it does not mean regulator-approved. Mini-grid operators, licensed distributors, solar installers and other energy providers have distinct roles and must not be conflated.

## Checks

```bash
npm run typecheck
npm test
npm run build
```

The root test command runs both suites. Backend tests cover the legacy marketplace/payment implementation, its Stellar/Soroban boundaries, and the new default-off payment API gate. Frontend tests include the planner-first homepage, public navigation without marketplace/payment prompts, energy-planner calculations, and legacy isolated payment-component tests; payment components are no longer reachable through public routes. The DOM tests use the `jsdom` development dependency and do not open a wallet or make a Testnet request. Frontend and backend production builds are also available through the root scripts. Contract tests require the separate Rust toolchain described in the contract README.

## Main remaining production work

- Redeploy the backend with this payment gate and verify `PAYMENT_FLOWS_ENABLED` is unset or `false`; frontend redirects alone cannot disable an already-running API. Deployment source/branch must be confirmed before treating production payments as paused.
- Keep marketplace and payment code/data dormant unless the product direction changes. Before any future Stellar reactivation, define a real transaction/fulfillment flow, verify recipient and refund handling, and complete a security review.
- Maintain private provider-document storage and reviewer access for existing records; no public provider onboarding is part of the current product.
