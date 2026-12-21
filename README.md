# PowerCircle

A Stellar-powered electricity marketplace connecting Nigerian consumers with alternative electricity providers. This repository contains a functional MVP: a React marketplace, an Express/TypeScript API, a Prisma/PostgreSQL data model, role-based workflows, and Soroban/Rust reference-contract source.

> **Demonstration boundary:** every provider, review, price and availability record in the local demo is fictional. PowerCircle is not an electricity distribution company. Platform verification is not regulatory licensing, and a request or payment never proves physical electricity delivery.

## Architecture

| Layer | Technology | Purpose |
| --- | --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS | Responsive public marketplace and role-specific dashboards |
| API | Node.js, Express, TypeScript, Zod | Validated REST API, authentication, authorization and workflow rules |
| Database | Prisma 7, PostgreSQL, `PrismaPg` | Production persistence and relational constraints |
| Local preview | Explicit in-memory demo repository | Complete workflow without requiring a database; resets on API restart |
| Payments | Stellar Testnet, Horizon, Freighter | Optional signed XLM demonstration with backend verification |
| Smart contract | Soroban/Rust | Purchase-request and payment-reference audit layer |

The repository interface keeps business rules independent of persistence. Set `DATABASE_URL` to use PostgreSQL; leave it unset for the labelled demo store.

## Quick start (demo mode)

Requirements: Node.js 22+ and npm.

```bash
npm install --prefix backend
npm install --prefix frontend
```

Start the API in one terminal:

```bash
npm run dev:api
```

Start the frontend in another:

```bash
npm run dev:web
```

Open the Vite URL (port `5173`). The frontend calls relative `/api` URLs; Vite proxies them to the API on port `3001`. Both servers bind to `0.0.0.0` for preview environments.

Use **Sign in → consumer demo / provider demo / admin demo**, or register a new account. The demo identities are:

- Consumer: `consumer@demo.powercircle` (Enugu)
- Provider: `greengrid@demo.powercircle` (GreenGrid Demo)
- Administrator: `admin@demo.powercircle`

Demo sign-in is disabled when PostgreSQL mode is active. Normal registration uses scrypt password hashing and signed bearer sessions.

## PostgreSQL setup

Copy `backend/.env.example` to `backend/.env`, set a strong `AUTH_SECRET`, and set `DATABASE_URL` to a direct PostgreSQL connection string. Then, from `backend`:

```bash
npm install
npx prisma generate
npx prisma migrate dev --name init   # first development database
# For an existing migrated database in deployment:
# npx prisma migrate deploy
npm run dev
```

Prisma 7 uses the generated client in `src/generated/prisma` and the `@prisma/adapter-pg` driver adapter. Generated files are intentionally ignored. If your environment cannot download Prisma's schema engine, generation must be run in a normal development/CI environment with access to Prisma's engine distribution; the in-memory demo remains available without it.

The schema covers users, roles/permissions, consumer and provider profiles, verification records and document metadata, service areas, services, pricing plans, requests, subscriptions, payments, Stellar transaction references, reviews, complaints and audit logs.

## Consumer journey

1. Register or use the consumer demo and confirm a Nigerian state/city.
2. Open **Marketplace** and filter by location, category, availability, customer type and pricing model.
3. Open a provider and compare services, naira plans, requirements, coverage and verification status.
4. Submit a connection/subscription request. The API checks that the provider lists coverage for that exact state/city.
5. Sign in as the provider and accept/reject the request. Only provider activation creates an active subscription; acceptance alone is not a physical connection.
6. On an accepted/active request, choose **Record demo payment** for a non-blockchain record, or **Pay with Freighter / Testnet** for a real optional XLM demonstration.
7. Track requests, subscriptions, payments and complaints from the role dashboards.

## Stellar Testnet payment flow

The browser never receives a secret key. The API creates an unsigned native-XLM transaction with a payment reference memo. Freighter signs it in the browser; the API submits it and fetches the canonical Horizon transaction before marking the payment **Verified**. Demo records use the distinct **Demo recorded** state and never receive a fake transaction hash.

A real attempt requires:

- a funded Stellar Testnet account connected in Freighter;
- Freighter set to Testnet;
- a provider profile with a valid, provider-controlled Testnet public destination;
- network access to `STELLAR_HORIZON_URL`.

Demo providers start without a Stellar destination, so they cannot accidentally receive a chain payment. A provider must explicitly configure a real Testnet public address in its profile before the consumer can prepare a payment. No funded wallet was used in the repository tests. Naira plan prices are references only; there is no automatic naira settlement or USDC conversion. Future naira integrations can be added behind the payment model.

Relevant environment variables are in `.env.example` and `backend/.env.example`:

```text
STELLAR_NETWORK=testnet
STELLAR_HORIZON_URL=https://horizon-testnet.stellar.org
STELLAR_NETWORK_PASSPHRASE=Test SDF Network ; September 2015
```

## Soroban contract

`contracts/powercircle-payments` contains Rust source for recording purchase requests, authorized lifecycle transitions, payment references, transaction hashes and events. It is an audit layer, not a token-transfer or delivery contract. See its README for the current `stellar contract build` and Testnet deployment commands. Contract compilation/deployment is not claimed until run with a compatible Stellar CLI and Rust `wasm32v1-none` toolchain.

## Verification and regulation

New provider listings start as **Pending verification**. Administrators can record platform decisions and supporting document metadata. **Verified (platform)** means platform staff reviewed the submission; it does not mean regulator-approved. Mini-grid operators, licensed distributors, solar installers and other energy providers have distinct roles and must not be conflated.

## Checks

```bash
npm run typecheck
npm test
npm run build
```

The backend tests cover location filtering, coverage rejection, request lifecycle authorization, subscription activation and demo-payment separation. Frontend and backend production builds are also available through the root scripts.

## Main remaining production work

- Run Prisma generation/migrations against a real PostgreSQL instance in CI or a developer environment.
- Compile, test, audit and optionally deploy the Soroban contract with a compatible toolchain.
- Execute a real Testnet payment with funded test identities and a provider-controlled destination.
- Add persistent document storage, production email/notification integrations, naira payment rails and a full security review before handling real value.
