# PowerCircle

A Stellar-powered electricity marketplace connecting Nigerian consumers with alternative electricity providers. This repository contains a functional MVP: a React marketplace, an Express/TypeScript API, a Prisma/PostgreSQL data model, role-based workflows, and Soroban/Rust reference-contract source.

> **Demonstration boundary:** every provider, review, price and availability record in the local demo is fictional. PowerCircle is not an electricity distribution company. Platform verification is not regulatory licensing, and a request or payment never proves physical electricity delivery.
>
> The six real-company listings in the target Supabase project are separate from this local demo fixture; see [the replacement report](docs/REAL_PROVIDER_REPLACEMENT.md) for their IDs, sources, and safeguards.

## Problem and solution

Nigerian consumers and alternative electricity providers need a clear way to discover plans, request service, track requests, and keep payment evidence separate from physical delivery claims. PowerCircle provides a role-based marketplace and request workflow, labelled demo/Testnet payment records, canonical Stellar verification, and an optional Soroban audit layer. It is a hackathon MVP, not a utility billing or electricity-delivery platform.

## Key features

- Nigerian location-aware provider discovery, service/plan comparison, and coverage validation.
- Consumer, provider, and administrator workflows with server-side authorization.
- Connection requests, provider lifecycle management, subscriptions, reviews, complaints, and audit records.
- Clearly separated demo payments and optional Stellar Testnet XLM demonstrations with VARIAL review/signing and Horizon reconciliation.
- Direct consumer Testnet payments from **Payments** or a provider profile, without requiring an accepted connection request.
- Optional Soroban RPC reference recording, invocation history, and separate Horizon/Soroban evidence states.
- In-memory demo mode for a zero-database hackathon preview and Prisma/PostgreSQL persistence for deployment.

## Architecture

| Layer | Technology | Purpose |
| --- | --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS | Responsive public marketplace and role-specific dashboards |
| API | Node.js, Express, TypeScript, Zod | Validated REST API, authentication, authorization and workflow rules |
| Database | Prisma 7, PostgreSQL, `PrismaPg` | Production persistence and relational constraints |
| Local preview | Explicit in-memory demo repository | Complete workflow without requiring a database; resets on API restart |
| Payments | Stellar Testnet, Horizon, VARIAL | Optional signed XLM demonstration with backend verification |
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

Use **Sign in → consumer demo / provider demo / admin demo**, or register a new account. The demo identities are:

- Consumer: `consumer@demo.powercircle` (Enugu)
- Provider: `greengrid@demo.powercircle` (GreenGrid Demo)
- Administrator: `admin@demo.powercircle`

Demo sign-in is disabled when PostgreSQL mode is active. Normal registration uses scrypt password hashing and signed bearer sessions.

## PostgreSQL setup

Copy `backend/.env.example` to `backend/.env`, set a strong `AUTH_SECRET`, and set `DATABASE_URL` to the PostgreSQL connection string used by the API. For Supabase, use the transaction pooler URL for runtime traffic. Optionally set `DIRECT_URL` to the direct database URL for Prisma CLI migrations and introspection; Prisma 7 prefers `DIRECT_URL` when it is present. Then, from `backend`:

```bash
npm install
npx prisma generate
npx prisma migrate deploy   # apply all checked-in migrations to a fresh database
npm run dev
```

Prisma 7 uses the generated client in `src/generated/prisma` and the `@prisma/adapter-pg` driver adapter. Generated files are intentionally ignored. If your environment cannot download Prisma's schema engine, generation must be run in a normal development/CI environment with access to Prisma's engine distribution; the in-memory demo remains available without it.

The schema covers users, roles/permissions, consumer and provider profiles, verification metadata, declared service areas, public project evidence, services, plans, requests, subscriptions, payments/quotes, Stellar/Soroban records, reviews, complaints, audit logs, shared provider accounts and consumer-owned wallet associations. The six supported company listings are seeded as independent unavailable, pending-verification profiles, with seven documented services, 39 service-area records and 39 source-backed evidence rows. They share one PowerCircle provider account; the final fresh database contains no company login, company wallet, consumer, plan, payment or demo rows. PostgreSQL starts with no priced plans, so consumers cannot request company service until onboarding, verification, availability and actual company-confirmed pricing are separately completed. An available provider listing with a positive provider-entered plan price can be used for a direct Testnet demonstration even while verification is pending. Every provider listing routes to one server-configured Testnet recipient (`STELLAR_TESTNET_DEMO_RECEIVER`, defaulting to the built-in demo address); the recipient is shared across listings and is shown in the review before signing. This is a Testnet demonstration, not NGN settlement, real electricity supply, or a claim of payout to each selected provider.

## Production deployment

PowerCircle is a **two-service application**: a static Vite frontend and a Node/Express API. A single static frontend deployment cannot provide the API by itself.

1. Deploy the API as a Node service with `DATABASE_URL` set for PostgreSQL, or leave it unset only for the explicitly labelled, non-persistent in-memory demo. Set a random `AUTH_SECRET` of at least 32 characters in production/PostgreSQL mode. Set `CORS_ORIGIN` to the exact frontend origin(s) when the services use different origins. On Render, put database credentials in the backend service's secret environment variables, never in frontend `VITE_` variables or source files. The API now performs a `SELECT 1` connectivity check before listening; a configured but unreachable database prevents startup instead of silently enabling demo persistence.
2. Generate and review the Prisma client and apply migrations only in an authorized environment with Prisma engine access and a PostgreSQL database. Set `DIRECT_URL` for CLI operations when using separate pooled runtime and direct migration connections; otherwise the CLI uses `DATABASE_URL`. The checked-in sequence is `20261220000000_init`, `20261221000000_add_ngn_quotes`, `20261221000001_provider_evidence_testnet`, and `20261222000000_shared_wallets`. On an empty application database, the final migration creates one shared provider account, seeds six reviewed company listings with seven services, 39 service areas and evidence rows, and cleans up only the exact legacy synthetic Testnet demo rows inserted by the preceding historical migration; the resulting database has no demo/login users, plans or payments. The sequence was validated against a disposable PostgreSQL-compatible PGlite database; it has not been applied to Supabase. This sequence is intended for an empty application schema, not for an in-place production upgrade with existing provider IDs. Supabase’s migration history and Prisma’s `_prisma_migrations` table are separate records; do not fabricate migration records or run a production migration before the separately approved reset/rebuild plan. See [the deployment runbook](docs/DEPLOYMENT.md) for migration-history requirements.
3. Build both applications. The normal offline/demo build is `npm run build`. For a PostgreSQL production build, use `npm run build:production`, which runs Prisma generation before compiling the backend and then builds the frontend. The Render backend build command is `npm ci && npm run build:production` with root directory `backend`; see [the deployment runbook](docs/DEPLOYMENT.md).
4. Start the API with `npm --prefix backend start` after the production build. The frontend can be hosted separately; set `VITE_API_BASE_URL` to the full API base URL including `/api`, for example `https://api.example.com/api` (the connected Vercel project’s intended value is `https://powercircle-api.onrender.com/api`). Leave it unset when the web host rewrites same-origin `/api` requests to the API.

| Variable | Required | Purpose |
| --- | --- | --- |
| `AUTH_SECRET` | Production/PostgreSQL | Stable signing secret for bearer sessions; minimum 32 characters |
| `ADMIN_SETUP_TOKEN`, `ADMIN_SETUP_EMAIL` | One-time initial administrator provisioning | High-entropy backend-only bootstrap token and server-configured first-admin email; remove the token immediately after the first admin is created. See [admin setup](docs/ADMIN_SETUP.md). |
| `PROVIDER_OWNER_SETUP_TOKEN` | One-time owner provisioning | Out-of-band, high-entropy, single-use setup token; unset immediately after account claim |
| `DATABASE_URL` | PostgreSQL mode | Runtime PostgreSQL connection string; unset selects the labelled non-persistent demo mode |
| `DIRECT_URL` | Optional for Prisma CLI | Direct migration/introspection connection string; takes precedence over `DATABASE_URL` in `prisma.config.ts`, never used by the runtime adapter |
| `CORS_ORIGIN` | Cross-origin frontend/API | Comma-separated exact frontend origins |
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

The first production administrator is provisioned through a separate one-time PostgreSQL-only bootstrap, not public signup: configure `ADMIN_SETUP_TOKEN` and `ADMIN_SETUP_EMAIL` as backend secrets, call `POST /api/auth/admin/setup` over HTTPS, then immediately remove the token and sign in through the regular login page. The database permits only the initial administrator through this flow; subsequent admin access must be managed through an authorized database-operator procedure. Follow [the admin setup runbook](docs/ADMIN_SETUP.md) and never put credentials or tokens in source control or chat.

The shared provider-owner account is provisioned only after the fresh-database migration. Generate a high-entropy `PROVIDER_OWNER_SETUP_TOKEN` out of band, set it as a backend secret, and deliver it to the authorized owner over a separate secure channel. The owner visits `/provider-owner/setup`, enters that token and chooses a password (12+ characters); the API hashes the password, creates the single `nwakoruche192@gmail.com` provider login, and attaches it to all six listings. The setup token is never persisted in the database and can only claim the account once; unset it immediately after setup. Do not put the token or password in source control or chat. The provider workspace has a listing selector; server-side ownership checks authorize only listings attached to that shared account.

For local demonstration, the explicitly labelled in-memory demo mode still provides fictional demo accounts and records. PostgreSQL mode does not seed demo records or enable demo sign-in.

## Consumer journey

1. Register as a consumer or provider, or use the consumer demo. Provider self-registration creates a separate account and pending marketplace listing; consumers can discover it by searching the listing’s declared state. To enable the shared Testnet demonstration, the provider must publish an available service plan with a positive provider-entered price. Pending listings remain explicitly unverified.
2. Open **Marketplace** and filter by location, category, availability, customer type and pricing model. Discovery respects every listed Nigerian service area; a provider outside the selected state/city is not shown as available there.
3. Open a provider and compare services, naira plans, requirements, coverage and verification status.
4. Submit a connection/subscription request. The API checks that the provider lists coverage for that exact state/city.
5. Sign in as the provider and accept/reject the request. Only provider activation creates an active subscription; acceptance alone is not a physical connection.
6. Open **Payments** (`/payments`) or a provider’s payment section and choose **Connect Wallet**. The wallet connects for the current browser session after Stellar Testnet is checked; it is not associated with or saved to the consumer’s PowerCircle account. A funded Testnet account is needed to submit a real Testnet transaction.
7. For a direct Testnet demonstration, select any available provider listing and a positive provider-listed plan price, then choose **Get NGN quote & prepare Testnet payment**. This works while PowerCircle verification is pending; it is not a real-provider payout. On an accepted/active request, request-linked payment still follows the request’s eligibility requirements. The NGN-to-XLM amount is calculated server-side from the selected plan’s price using a demonstration-only rate. Preparation requires an explicitly connected Testnet wallet. The server routes every provider-linked Testnet demo payment to the configured recipient shared across listings; the exact recipient is shown for review before signing.
8. Review the NGN plan price, demonstration-only NGN-per-XLM rate, equivalent XLM, quote ID/expiry, estimated Stellar network fee, consumer source, server-configured shared Testnet recipient, asset, memo, selected provider/plan reference and network. Explicitly confirm the review, then select **Sign with VARIAL**. Signing is not submission or success.
9. The API submits the exact signed envelope and independently fetches the canonical Horizon transaction and payment operation. Only that evidence can produce **Verified**. The panel keeps the transaction hash and Stellar Testnet Explorer link visible for pending, verified and failed outcomes; **Payments** provides the same tracking in history.

### Exact consumer payment access

- **Discover/select:** open **Marketplace** (`/marketplace`) and choose **View plans** on a provider, or open **Payments** and select a provider in **Direct Testnet payment**. Signed-in consumers can prepare directly without an accepted request; request-linked panels still require an accepted/active request. Provider/service/plan references remain specific to the selected listing, but Testnet demonstration payments go to the server-configured recipient shared across provider listings. The server derives the receiver; the browser cannot supply a destination, and the full address appears for review before signing.
- **Request/track:** submit a plan request from the provider page when a request-linked plan is wanted. After the provider accepts it, open **My requests** (`/requests`) from the consumer navigation, or use **Recent requests** on **Overview** (`/dashboard`). Both locations mount the same payment panel for accepted/active requests.
- **Connect/review/sign:** select **Connect Wallet** in the header, provider card, Payments direct-payment section, or payment panel. VARIAL must report Testnet with passphrase `Test SDF Network ; September 2015`; the adapter checks the current account and network again at signing. The compact wallet menu shows a shortened address, Testnet indicator, full address, Copy Address, reconnect, and Disconnect. The UI shows the backend-prepared consumer source, server-configured recipient, amount, asset, memo, prepared hash, and for NGN plans the quote ID, expiry, demonstration rate, NGN price and separate network-fee estimate before any signature request.
- **Submit/track:** confirm the review and select **Sign with VARIAL**. The backend—not the browser—routes to the server-configured shared Testnet recipient while retaining the selected provider/plan association, validates the exact signed XDR and quote binding, rejects modified/expired/mismatched quotes, submits it, and independently checks Horizon. **Payment records** (`/payments`) shows direct/request labels, demo, Horizon-verified, Soroban-only, pending, and failed distinctions with Testnet Explorer links whenever a backend transaction hash exists. Request-linked history also retains the original NGN price, rate, quoted and actual XLM, network fee, quote expiry and hash.
- **Prerequisites:** a direct Testnet demo needs no connection request, but it requires an available provider listing, a positive provider-entered plan price, a connected and funded consumer Testnet wallet, and Testnet backend configuration. Provider platform verification and a provider wallet are not required for this shared-recipient demonstration. A request-linked payment still requires an accepted/active request and its original plan snapshot. All provider-linked Testnet demonstrations use the same server-controlled recipient across listings. The configured address must be reviewed before signing; a Testnet transaction is not NGN settlement, platform verification, or proof of electricity supply. Never enter a secret key, recovery phrase or wallet password in PowerCircle.

## Hackathon demo walkthrough and capture checklist

Use the demo sign-in buttons rather than real credentials. A complete local demonstration is:

1. **Consumer registration/login:** register a new consumer or use `consumer@demo.powercircle`; capture the dashboard and location.
2. **Discovery/comparison:** open Marketplace, filter by Enugu, compare GreenGrid Demo plans, and capture coverage/verification labels.
3. **Request submission:** submit a connection request and capture its pending state.
4. **Provider management:** sign in as `greengrid@demo.powercircle`, accept the request, and capture the provider dashboard. Acceptance is not a physical connection claim.
5. **Wallet and payment review:** on an accepted/active request, select **Connect Wallet** and confirm the public address plus Stellar Testnet. Choose **Record demo payment** for a no-chain record. For the optional Testnet path, use a funded test wallet, prepare the transaction, and review every field before VARIAL signing; never claim signing equals success.
6. **History/reconciliation:** open Payment records and capture demo/Testnet labels, Horizon and Soroban columns, invocation history, and pending/uncertain states. Use reconciliation only with a real backend-recorded hash.

For submission screenshots, capture: marketplace filters, provider comparison, consumer request, provider acceptance, payment review, labelled payment history, and the architecture/limitations page. Do not include wallet secrets, database credentials, real personal data, or fabricated transaction hashes.

## Stellar Testnet payment flow

The browser never receives a secret key. For an accepted/active request with an NGN plan, `POST /api/payments/stellar/quote` creates a unique, expiring quote using the backend-only `NGN_PER_XLM` demonstration rate. A direct payment instead supplies `providerId`, a selected `planId`, and the consumer source; it never supplies a request ID or a browser-chosen XLM amount. `POST /api/payments/stellar/prepare` can create a request quote automatically for compatibility, but a direct preparation must supply the direct quote's `quoteId`. The backend calculates and binds the exact seven-decimal XLM amount, consumer source, server-derived shared demo destination, payment type and selected provider/plan reference. It then creates an unsigned native-XLM transaction with a payment reference memo and stores the hash of that exact transaction. VARIAL signs the envelope in the browser after the current source account and Testnet network are checked; the API decodes and validates the signed XDR, quote ID/expiry/binding and prepared hash, submits it if necessary, and fetches canonical Horizon evidence before marking the payment **Verified**. Modified, expired or mismatched quotes are rejected. Payment history retains the original NGN price, conversion rate, quoted XLM, actual submitted XLM, network fee and transaction hash. Demo records use the distinct **Demo recorded** state and never receive a fake transaction hash. The demonstration rate is not a real exchange or redemption guarantee; Testnet XLM is not real naira and does not settle a provider's naira bill. Horizon success is chain evidence only, not proof of electricity delivery or naira settlement.

The frontend VARIAL tests mock the SDK and API boundaries for deterministic coverage. They do not represent a real wallet signature, a live Testnet submission, or independent Horizon verification; those require the manual runbook below with a real VARIAL Testnet wallet.

Payment states have distinct meanings:

- **Pending**: prepared or not yet submitted; no verified chain payment.
- **Submitted**: the backend is processing submission; the outcome is not yet proven.
- **Verification pending**: the hash is known but Horizon has not established a successful/failed outcome. This is uncertain, not failed.
- **Verified**: canonical Horizon transaction and payment operation matched source, destination, native asset, exact amount and memo.
- **Failed**: canonical Horizon evidence confirms a failed transaction.
- **Refunded** and **Demo recorded** remain separate terminal/demo states.

A Testnet demonstration attempt requires:

- a funded consumer Stellar Testnet account connected through a supported wallet adapter;
- the adapter set to Testnet (`Test SDF Network ; September 2015`);
- an authenticated consumer, confirmed plan and network access to `STELLAR_HORIZON_URL`.

The Testnet receiver is configured in the backend and shared across provider listings; it defaults to the built-in demo address unless `STELLAR_TESTNET_DEMO_RECEIVER` is set. Configure only a Testnet public address and always review the recipient shown before signing. Testnet XLM is not real naira, is not NGN settlement and does not represent electricity supply. No funded wallet or real payment was used in repository tests.

Relevant environment variables are in `.env.example` and `backend/.env.example`:

```text
STELLAR_NETWORK=testnet
STELLAR_HORIZON_URL=https://horizon-testnet.stellar.org
STELLAR_NETWORK_PASSPHRASE=Test SDF Network ; September 2015
# Demonstration quotation only; backend configuration, not a live market rate.
NGN_PER_XLM=1500.00
NGN_QUOTE_TTL_MS=300000
```

The backend deliberately enables chain payments only for Testnet with the Testnet passphrase. Do not point the application at mainnet or put a real wallet secret in either environment template.

### Manual Testnet runbook

These are procedures to execute with your own test identities, not results claimed by this repository.

1. **Prepare identities.** Fund a consumer Testnet account through VARIAL/Friendbot. The backend uses one configured Testnet recipient shared across listings; providers cannot enter a per-listing destination. Confirm VARIAL is on Testnet and review the complete recipient before signing. Never enter a secret key into PowerCircle.
2. **Connect, prepare and review.** Choose **Payments → Direct Testnet payment**, a provider, and a confirmed plan, or select an accepted/active request and plan. Choose **Connect Wallet**, confirm the displayed public address and Stellar Testnet network, then choose **Get NGN quote & prepare Testnet payment** for a direct payment (or **Prepare Testnet payment** for a request) and compare every field in the review panel. The backend returns an unsigned XDR and prepared hash; no signature has happened yet.
3. **Incorrect fields.** Use the offline Stellar tests or a separate test transaction to verify rejection of an incorrect destination, non-native asset, wrong amount, wrong memo, extra operation and altered fee/sequence. Do not submit a deliberately wrong real payment. API validation should return a 4xx response and must not mark the record verified.
4. **Sign and submit.** Confirm the review, select **Sign with VARIAL**, and wait for the backend response. A VARIAL response only means a signed envelope exists. The panel displays pending/submission state and the transaction hash with a Stellar Testnet Explorer link; **Verified** requires independent Horizon confirmation.
5. **Independent verification.** Compare the returned hash and ledger with Horizon/a block explorer and confirm the canonical payment operation. The backend repeats this check before writing **Verified**. The same hash/link remains available in **Payment records** for pending, verified and failed records. A verified chain payment is not proof of naira settlement, off-chain provider receipt or electricity delivery.
6. **Duplicates and replay.** Retrying the same signed envelope must reconcile the same hash and must not create another payment. A different envelope for the same payment, or the same hash attached to another payment, must be rejected. Preparation retries for an unchanged pending payment reuse the pending record; changing the consumer wallet or selected provider/plan requires a fresh preparation. The receiver remains the fixed shared PowerCircle Testnet demo address.
7. **Failed or pending outcomes.** A canonical failed transaction becomes **Failed**. A timeout, 404 before canonical availability, or Horizon/network uncertainty remains **Verification pending** (or **Submitted** while processing). Use **Check Horizon** in transaction history; it uses the backend-stored hash, never a frontend-supplied hash. Do not create a duplicate payment while the outcome is unknown. After a confirmed failure, start a new payment if needed.
8. **Record actual evidence.** Save the payment ID, transaction hash, ledger, Horizon response/check time and any error. Do not fabricate a hash or verification result.

The API endpoint `POST /api/payments/:id/stellar/reconcile` is consumer-only and uses the stored hash. Submission returns HTTP 202 for an unresolved outcome, 200 for verified/confirmed-failed outcomes, and 4xx for invalid or conflicting input.

## Soroban contract

`contracts/powercircle-payments` contains Rust source for recording purchase requests, selected plan references, authorized lifecycle transitions, immutable payment references, transaction hashes and events. It is an audit layer, not a token-transfer or delivery contract. See the contract README for state/authorization rules and [`docs/SOROBAN_TESTNET_DEPLOYMENT.md`](docs/SOROBAN_TESTNET_DEPLOYMENT.md) for a step-by-step Testnet-only build, deploy, verification, and optional backend configuration guide.

The contract source includes tests for authorization, lifecycle and payment transitions, replay and idempotency. The backend also includes an optional Soroban RPC adapter with exact-envelope retry persistence, authorization checks, canonical response/event reconciliation, and sanitized invocation history. The contract requires an existing purchase request and a consumer-or-admin operator; register that request with the appropriate signature before recording a payment reference. Direct payments are Horizon-only in this UI; Soroban actions remain request-linked. Horizon payment verification and Soroban contract verification remain separate; both are required for the UI's dual-verified count. **Contract compilation and deployment are not claimed until actually run with a compatible toolchain.** No real Testnet transaction or independent real-transaction verification is claimed by the repository's offline tests.

## Verification and regulation

New provider listings start as **Pending verification**. Administrators can record platform decisions and supporting document metadata. **Verified (platform)** means platform staff reviewed the submission; it does not mean regulator-approved. Mini-grid operators, licensed distributors, solar installers and other energy providers have distinct roles and must not be conflated.

Request lifecycle is **Pending, Accepted, Rejected, Active, Completed, Cancelled**. Acceptance does not claim physical connection or electricity delivery.

## Checks

```bash
npm run typecheck
npm test
npm run build
```

The root test command runs both suites. Backend tests cover location filtering, coverage rejection, request lifecycle authorization, subscription activation, demo-payment separation, plan binding, NGN conversion precision, quote uniqueness/expiry/tampering, exact Stellar field/amount/fee validation, payment evidence persistence, hash replay/immutability, canonical Horizon verification, plus mocked-RPC Soroban assembly/authorization/event reconciliation and API retry/privacy boundaries. Frontend tests cover VARIAL connection/authorization, disconnect/reconnect and two-account switching, Testnet network rejection (including the signing-time recheck), signing failures and signer mismatches, signed-XDR normalization, submission request shape and quote binding, direct provider initiation, stale prepared-state invalidation, NGN quotation review, and the integrated payment panel's explicit connection, review, pending/success/failure, hash and Explorer-link behavior with mocked boundaries. The DOM tests use the `jsdom` development dependency; they do not open a wallet or make a Testnet request. Frontend and backend production builds are also available through the root scripts. Contract tests require the separate Rust toolchain described in the contract README.

## Main remaining production work

- Complete the Render deployment and verify its production Prisma migration history, existing-data backfill, and deployed API. The baseline, quote, and additive evidence/Testnet migrations have passed fresh and 39-row legacy-data checks in disposable PostgreSQL. No production migration, Render deployment, or live chain transaction occurred in this change; existing-data backfill and the deployed API still require reviewed production validation.
- Install Rust 1.91+ and Stellar CLI 30.1.0+, then run the Soroban native tests and `stellar contract build`; review and optionally deploy the contract to Testnet.
- Execute an optional Testnet demonstration payment with funded consumer test identities and a confirmed plan, then independently verify and record the actual result. It uses the one backend-configured recipient shared across provider listings.
- Add persistent document storage, production email/notification integrations, naira payment rails and a full security review before handling real value.
