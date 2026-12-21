# PowerCircle architecture

## Status

PowerCircle is a marketplace MVP. All provider, location, plan, review and availability records shipped with the app are **demonstration data**, not claims about real companies or electricity delivery. Provider verification means only that platform staff reviewed submitted documents; it is not a regulatory licence.

## Choices

- **React + TypeScript + Vite + Tailwind** for a responsive, reusable public and authenticated UI.
- **Express + TypeScript + Zod** for a validated REST API.
- **Prisma + PostgreSQL** for the production data model. The schema includes roles, profiles, verification evidence, service areas, plans, requests, subscriptions, payments, Stellar references, reviews, complaints and audit events.
- A repository interface keeps business rules independent of persistence. When `DATABASE_URL` is absent, the API uses a clearly labelled, resettable **in-memory demo store** so the complete workflow can be previewed locally. Set `DATABASE_URL` to use PostgreSQL instead.
- **Stellar Testnet + Freighter** for optional native-asset payment demonstrations. The browser never receives a secret key. The API builds unsigned transactions, the consumer signs with Freighter, and the API verifies the submitted transaction before marking it verified. A non-blockchain demo record is explicitly separate and never counts as a verified Stellar payment.
- **Soroban/Rust** contract source records purchase requests and payment references and emits events. Contract deployment is optional and documented separately; the MVP does not claim a contract is deployed until its contract ID and network are configured.

## Workflow

1. A consumer registers and selects a Nigerian state/city.
2. Discovery only returns providers whose service areas include that location.
3. The consumer compares plans and submits a connection/subscription request.
4. The provider accepts or rejects it. Acceptance does not assert physical connection.
5. An accepted request can be activated by the provider after provider-side confirmation, or completed/cancelled through the explicit lifecycle.
6. The consumer can record a labelled demo payment or complete a real Freighter/Stellar Testnet transaction. Only verified chain transactions receive a Stellar hash and verified status.
7. Consumers, providers and administrators see role-scoped requests, subscriptions, payments, verification and complaints.

## Security and real-world boundaries

- Passwords are hashed with Node's scrypt; sessions use signed bearer tokens. Authorization is enforced server-side.
- No wallet secret, provider secret or database credential is shipped to the browser.
- Prices remain denominated in naira for marketplace comparison. Stellar payments use a separate asset and an explicit conversion/reference record; USDC is not assumed to settle naira.
- Payment verification is not proof of electricity delivery. Physical metering, connection and supply remain provider/regulator responsibilities.

## Stellar payment state and trust boundaries

The API is the only component that constructs and submits a payment. It stores a prepared transaction hash, plan/consumer/provider snapshots and an immutable submitted hash. Freighter returns a signed envelope to the browser; that response is never treated as payment success. The backend decodes the envelope and checks the exact prepared hash and semantic fields before submission.

Canonical Horizon evidence is required for **Verified**. The backend checks the transaction hash, source and memo, then independently checks the single canonical payment operation's source, destination, native asset and exact seven-decimal amount. A missing transaction, timeout or unavailable Horizon produces **Submitted** or **Verification pending**, not an automatic **Failed** result. A canonical unsuccessful transaction produces **Failed**. `POST /payments/:id/stellar/reconcile` uses only the backend-stored hash and is available to the owning consumer.

Payment updates use optimistic status/hash guards, per-payment operation serialization in the API process, and database uniqueness constraints for memos and hashes. A different signed envelope for the same payment or reuse of a hash by another payment is rejected. Terminal verified/failed/refunded records cannot be silently overwritten. Production deployments should additionally run submission through a single controlled worker or equivalent database locking/lease design.

## Soroban audit layer

The optional contract records a consumer/provider/plan request and payment references; it does not transfer tokens. Consumer, provider and administrator permissions are checked against recorded addresses. Payment hashes are immutable and globally indexed, exact retries are idempotent, verification/refunds require the administrator, and unresolved payments block request rejection/cancellation. Events publish purchase, request and payment transitions for off-chain review. TTLs are placeholders requiring a retention review. Native tests and WASM build/deployment are separate manual steps; no deployment is implied by source presence.
