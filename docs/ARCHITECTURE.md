# PowerCircle architecture

## Status

PowerCircle is currently a planner-first household electricity tool. Public provider discovery and payment UI are paused; provider records, private reviewer tooling, Stellar and Soroban implementations remain as legacy backend capabilities. Payment-mutating API routes return HTTP 503 unless `PAYMENT_FLOWS_ENABLED=true` is explicitly configured, and the background payment reconciler is off by default. The workflow and payment details below describe retained legacy architecture, not the current public user journey. Planner figures are estimates, not live appliance measurements or electricity-delivery claims.

## Choices

- **React + TypeScript + Vite + Tailwind** for a responsive, reusable public and authenticated UI.
- **Express + TypeScript + Zod** for a validated REST API.
- **Prisma + PostgreSQL** for the production data model. The schema includes roles, profiles, verification evidence, service areas, plans, requests, subscriptions, payments, Stellar references, reviews, complaints and audit events.
- A repository interface keeps business rules independent of persistence. When `DATABASE_URL` is absent, the API uses a clearly labelled, resettable, **non-persistent in-memory demo store** so the complete workflow can be previewed locally. Set `DATABASE_URL` to use PostgreSQL instead. PostgreSQL mode performs a real startup connectivity query and fails closed if the database is unavailable; `DIRECT_URL` is reserved for Prisma CLI migrations/introspection.
- **Stellar Testnet + VARIAL** for optional native-asset payment demonstrations. The browser never receives a secret key. The API builds unsigned transactions, the consumer signs with VARIAL, and the API verifies the submitted transaction before marking it verified. A non-blockchain demo record is explicitly separate and never counts as a verified Stellar payment.
- **Soroban/Rust** contract source records purchase requests and payment references and emits events. The backend includes an optional Soroban RPC adapter for preparing, authorizing, submitting, reading, and reconciling references. Contract deployment remains optional and is not claimed until its contract ID and network are configured and independently verified.

## Workflow

1. A consumer registers and selects a Nigerian state/city.
2. Discovery only returns providers whose service areas include that location.
3. The consumer compares plans and submits a connection/subscription request.
4. The provider accepts or rejects it. Acceptance does not assert physical connection.
5. An accepted request can be activated by the provider after provider-side confirmation, or completed/cancelled through the explicit lifecycle.
6. The consumer can record a labelled demo payment or complete a real VARIAL/Stellar Testnet transaction. Only verified chain transactions receive a Stellar hash and verified status.
7. Consumers, providers and administrators see role-scoped requests, subscriptions, payments, verification and complaints.

## Security and real-world boundaries

- Passwords are hashed with Node's scrypt; sessions use signed bearer tokens. Authorization is enforced server-side.
- No wallet secret, provider secret or database credential is shipped to the browser.
- Prices remain denominated in naira for marketplace comparison. Stellar payments use a separate asset and an explicit conversion/reference record; USDC is not assumed to settle naira.
- Payment verification is not proof of electricity delivery. Physical metering, connection and supply remain provider/regulator responsibilities.

## Stellar payment state and trust boundaries

The API is the only component that constructs and submits a payment. For request-linked NGN plans it first stores a unique, expiring server quote with the original NGN price, backend-only demonstration rate, exact seven-decimal XLM amount, consumer wallet, shared PowerCircle Testnet demonstration receiver and selected listing/plan reference. This receiver is platform-owned, not an electricity-provider wallet; Testnet XLM does not settle NGN or prove electricity delivery. PostgreSQL intentionally seeds no plans or payment records, and the six provider listings are unavailable/pending verification until separately onboarded. API-facing request, subscription and payment `consumerId` values are User IDs; the quote separately retains `consumerProfileId` for the persistent ConsumerProfile relation. The prepared transaction and payment history retain that binding, prepared hash, actual submitted XLM, network fee and immutable submitted hash. Direct payments retain their separate quote flow. A configured Stellar wallet adapter returns a signed envelope to the browser; that response is never treated as payment success. The backend decodes the envelope and checks the exact prepared hash, quote ID/expiry/binding and semantic fields before a new submission. Existing submitted/terminal hashes can still be reconciled without creating another payment.

Consumer wallet associations are scoped by both `userId` and Testnet public key. A backend-generated short-lived challenge must be signed by the claimed address before an association is connected. Reconnection replaces the active association only after proof; account changes run the same proof; disconnect only affects the active association. No secret key is persisted. Shared provider ownership is represented by one `ProviderAccount` linked to all six listing profiles, while listing-specific mutations are checked server-side against the authenticated account owner.

Canonical Horizon evidence is required for **Verified**. The backend checks the transaction hash, source and memo, then independently checks the single canonical payment operation's source, destination, native asset and exact seven-decimal amount. A missing transaction, timeout or unavailable Horizon produces **Submitted** or **Verification pending**, not an automatic **Failed** result. A canonical unsuccessful transaction produces **Failed**. `POST /payments/:id/stellar/reconcile` uses only the backend-stored hash and is available to the owning consumer.

Payment updates use optimistic status/hash guards, per-payment operation serialization in the API process, and database uniqueness constraints for memos and hashes. A different signed envelope for the same payment or reuse of a hash by another payment is rejected. Terminal verified/failed/refunded records cannot be silently overwritten. Production deployments should additionally run submission through a single controlled worker or equivalent database locking/lease design.

## Soroban audit layer

The optional contract records a consumer/provider/plan request and payment references; it does not transfer tokens. Consumer, provider and administrator permissions are checked against recorded addresses. Payment hashes are immutable and globally indexed, exact retries are idempotent, verification/refunds require the administrator, and unresolved payments block request rejection/cancellation. Events publish purchase, request and payment transitions for off-chain review. TTLs are placeholders requiring a retention review.

The backend adapter keeps the **Horizon payment transaction hash** and the **Soroban invocation hash** as separate values. It persists backend-only signed retry envelopes and invocation attempt history with immutable bindings, checks the exact contract/method/arguments and simulated authorization before submission, and reconciles canonical RPC responses and matching payment events. `POST /payments/:id/soroban/record` creates or retries a reference operation; `POST /payments/:id/soroban/reconcile` refreshes both evidence domains. Soroban success never substitutes for canonical Horizon payment verification: the combined payment is dual-verified only when both domains are verified. The sanitized `GET /payments/:id/soroban/invocations` response never includes signed XDR.

The contract's `record_payment_reference` requires an existing purchase request with the same reference and a consumer-or-administrator operator. The current payment flow uses the payment memo as that reference; a deployment must register that purchase request with the appropriate consumer signature before using the adapter. The backend adapter does not fabricate a consumer signature or silently register a request. If the request is missing or the operator is unauthorized, simulation rejects the invocation and nothing is submitted. Backend-held Testnet consumer keys are therefore a deployment security decision, not a browser-wallet flow.

Offline tests use the real SDK transaction/XDR code with RPC mocked. They do not compile or deploy the Rust contract, and no live Testnet invocation is implied. Native tests, WASM build, deployment, and independent contract reads remain separate manual steps.
