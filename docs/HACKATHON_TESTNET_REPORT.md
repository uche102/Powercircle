# PowerCircle Hackathon Stellar Testnet Demonstration

> **Historical snapshot:** This report describes the earlier per-provider wallet/evidence design and is superseded by the shared-provider-account and consumer-owned wallet implementation. Do not use its prior migration, provider-wallet, or rollout instructions; see [the deployment runbook](DEPLOYMENT.md) and [architecture](ARCHITECTURE.md) for current behavior.

**Execution date:** 2026-12-21 (UTC)  
**Scope:** Stellar Testnet demonstration only. Testnet XLM has no naira denomination or real monetary value.  
**Status:** **Backend Soroban adapter implemented with offline mocked tests; contract compilation and live Testnet execution remain blocked.** No deployment, wallet activity, transaction hash, or successful contract test is claimed. The current frontend uses `@stellar/varial-sdk`; no live VARIAL Testnet wallet session or payment has been verified.

> **Provider-evidence/Testnet-wallet follow-up (2026-12-21):** the additive Prisma migration `20261221000001_provider_evidence_testnet` is checked in but not applied to Supabase. Fresh and 39-row legacy-shaped disposable PostgreSQL runs passed; the latter preserved all 39 areas, created 39 evidence rows, left real-provider wallets null, and added one isolated demo. Complete-directory Prisma history diagnosis showed no edited/failed migrations or discrepancy. PaymentQuote columns/defaults/indexes match the Prisma schema. Backend/frontend typechecks and production build passed; suites passed 99 backend tests in 13 files and 42 frontend tests in 5 files. No production application-table write, deployment, live wallet, or Testnet transaction occurred.

## 1. Existing contract inspected

The existing source is `contracts/powercircle-payments/src/lib.rs`, with its crate configuration in `Cargo.toml` and procedures in `README.md`.

Its architecture was retained: it is an audit/reference layer for purchase requests, selected plan references, authorized lifecycle transitions, payment states, transaction-hash replay protection, and events. It does **not** transfer tokens, settle naira, or prove that electricity was delivered. No contract architecture replacement was made.

The backend and frontend contain the Stellar payment preparation/review/signing/submission/reconciliation flow. The backend now also contains a Soroban RPC adapter, separate Horizon/invocation hashes, backend-only signed retry envelopes, invocation persistence, and sanitized history responses. The frontend displays Soroban status/history separately from Horizon verification. These are source and offline-test results only: no contract deployment configuration, contract ID, or live on-chain integration is claimed.

## 2. Checks actually executed

| Check | Observed result |
| --- | --- |
| Native Rust installation | `rustc 1.95.0 (59807616e 2026-04-14)` and `cargo 1.95.0 (f2d3ce0bd 2026-03-21)` were installed in temporary sandbox storage from the checksum-verified npm package `@rust-sandbox/rust-1-95-x86_64-linux`. This is not a complete Soroban toolchain. |
| Target listing | `rustc --print target-list` includes `wasm32v1-none`. The target's standard-library component is not installed. |
| WASM target probe | A temporary `no_std` compile for `wasm32v1-none` failed with `E0463: can't find crate for core` and reported that the target may not be installed. No contract WASM was produced. |
| Native contract tests | `cargo test --offline` in a temporary copy failed during dependency resolution: `no matching package named soroban-sdk found`. No contract tests ran and no test pass is claimed. |
| Stellar CLI | `stellar` is not installed. The official CLI 30.1.0 release metadata and SHA-256 digest were inspected, but the binary download could not be completed because the release-asset hosts are unreachable from this sandbox. |
| GitHub Actions | `.github/workflows/soroban-contract.yml` was added for native tests and `stellar contract build`. The dispatched run `50890814590` failed before any job step because GitHub reported that the account is locked due to a billing issue. The workflow is now manual-only; it performs no deployment or wallet operation. |
| Offline application checks | `npm run typecheck` passed for backend and frontend; `npm test` passed 75 backend + 29 frontend = 104 tests in 11 files; backend and frontend production builds passed. The clean Render sequence `npm ci && npm run build:production` also passed with `NODE_ENV=production`, while the ordinary offline `npm run build` passed without Prisma generation. The Soroban tests use the real SDK transaction/XDR code with RPC mocked; they do not prove live Horizon, Soroban RPC, contract, or Testnet behavior. |
| Earlier PostgreSQL/Prisma baseline review | At that earlier point, the baseline and NGN quote migrations were applied to fresh local PostgreSQL databases, and their equivalent schema/history was checked against Supabase. A read-only normalized schema comparison matched Supabase and a fresh Prisma deploy (378 objects; fingerprint `363aab2d9e514403c6a4a0a2ee4f117e`). The approved Supabase history-only baseline was written with the verified SQL-equivalent transaction and read back with both exact checksums; the application schema fingerprint remained unchanged. This historical row predates the additive migration described in the follow-up note above. No application-table DDL, live chain transaction, or Render deployment occurred in that baseline review. |
| UI integration verification (2026-12-21) | `npm run typecheck`, `npm test` (45 backend + 21 frontend = 66 tests in 8 files), and `npm run build` passed after the consumer payment UI integration. Frontend DOM tests mock VARIAL and the API; no wallet connection, signature, Testnet submission, or Horizon payment verification was performed. |
| Testnet connectivity | Requests to Horizon Testnet, Soroban Testnet RPC, and Friendbot failed with TLS connection errors in this sandbox. |
| Legacy Freighter/browser (historical check) | The earlier report found no Freighter executable, browser wallet session, or browser automation runtime. No wallet was connected or funded; VARIAL was not tested in that run. |

The npm-installed toolchain and temporary probe files are outside the repository and are not project dependencies.

## 3. Demonstration evidence register

The following fields are intentionally **not available**, rather than filled with placeholders that could be mistaken for real values:

| Required evidence | Status |
| --- | --- |
| Contract compilation result | Not completed; dependency and WASM target are unavailable locally, and CI did not start. |
| Native contract test result | Not run; no tests executed. |
| Contract WASM hash | Not available. |
| Contract ID | Not available; no deployment occurred. |
| Deployment transaction hash | Not available; no deployment occurred. |
| Testnet payment transaction hash | Not available; no payment was signed or submitted. |
| Horizon verification evidence | Not available; no canonical transaction/operation was fetched. |
| Screenshots | No live demonstration screenshots were captured. Use the procedure below for a real browser demonstration. |

## 4. Manual procedure to complete the demonstration

Perform these steps in an environment with Rust, crates.io access, Stellar CLI, Testnet RPC/Horizon access, and a VARIAL-enabled browser. Do not put secret keys in this repository, shell history, frontend code, or documentation.

1. **Build and test the unchanged contract.** Use Rust 1.95.0 or a newer compatible release, install `wasm32v1-none`, and install Stellar CLI 30.1.0 or a compatible later CLI:

   ```bash
   cd contracts/powercircle-payments
   rustup target add wasm32v1-none
   cargo test
   stellar contract build
   ```

   Save the actual test output and the SHA-256 of `target/wasm32v1-none/release/powercircle_payments.wasm`. The manually dispatched workflow `.github/workflows/soroban-contract.yml` can perform the same build/test steps after the repository Actions billing lock is resolved.

2. **Prepare Testnet identities and funds.** Create separate administrator, consumer, and provider Testnet identities using the CLI secure keystore or VARIAL. Fund them with Friendbot or another legitimate Testnet faucet. Record public addresses only in the deployment record; keep secrets in the secure keystore/browser wallet.

3. **Deploy only to Testnet.** From the contract directory, deploy the built WASM with the administrator identity and the constructor's administrator public key. Save the actual contract ID, deployment transaction hash, WASM hash, RPC endpoint, and timestamp from the command output. Independently read the contract back through Soroban RPC or a block explorer before invoking it.

4. **Review and test the Phase 3 integration against the deployed contract.** The backend adapter now exists; configure its deployed contract ID, RPC URL, and authorized backend identity in the deployment secret environment. Bind each purchase request to its contract reference, respect `require_auth`, enforce unique transaction hashes, and reconcile contract events with backend payment records. Run the offline authorization/duplicate/pending/failed/event tests, then perform a separately authorized Testnet invocation and independent read-back. Do not treat a contract event or an on-chain payment as proof of electricity delivery.

5. **Run the consumer journey in VARIAL.** Log in as the consumer, discover a provider at `/marketplace`, select a plan at `/providers/:id`, and request service. Have the provider or administrator use the separate authorized wallet panel to register a Testnet public key. Registration validates public-key format and Testnet configuration; it does not independently prove wallet ownership. Open `/requests` (or recent requests on `/dashboard`), select **Connect VARIAL Wallet**, and confirm the public address and Stellar Testnet network. For a request-linked NGN plan, prepare the transaction to receive the backend's demonstration-only NGN-to-XLM quote, then review the NGN price, rate, quoted XLM, quote expiry, separate estimated network fee, source, authorized provider destination, native XLM asset, memo, plan, and Testnet passphrase before signing with VARIAL. Direct payments select a confirmed plan and also require a backend-generated NGN quotation; the browser cannot choose an XLM amount. Confirm sufficient Testnet funds for the amount and fee; never claim that Testnet XLM is naira or that signing equals settlement.

6. **Verify before displaying success.** Submit through the backend and independently fetch the canonical Horizon transaction and its payment operation. Update the dashboard only when the backend records `Verified`. Keep `Submitted` and `Verification pending` distinct from `Verified` and `Failed`; the payment panel and `/payments` retain the transaction hash and Stellar Testnet Explorer link. Retry only the same signed envelope/hash and reconcile uncertain outcomes rather than creating duplicates.

7. **Record the Soroban reference and final evidence.** After the Phase 3 adapter is configured and authorized, invoke the contract with the consumer/provider/administrator identity appropriate to the operation. Save the contract invocation hash, payment reference, contract event, Horizon transaction hash, ledger, and operation evidence in the deployment record. The consumer dashboard shows the verified transaction and contract reference separately without claiming physical delivery.

## 5. Remaining requirements

- Resolve the GitHub Actions billing lock or run the workflow on another authorized CI environment.
- Obtain the `wasm32v1-none` standard-library component and crates.io dependencies.
- Install Stellar CLI 30.1.0+ and verify its version and Testnet RPC configuration.
- Provide funded Testnet administrator, consumer, and provider identities and a VARIAL-enabled browser.
- Configure and test the backend Soroban adapter against a real deployed contract; the offline adapter tests passed, but no live Soroban integration was completed in this run.
- Complete the Render deployment and verify its production Prisma migration history and API. Local/Supabase schema and isolated persistence checks passed, but no Render deployment or live Testnet payment was performed.
- Record real hashes and evidence only after the corresponding commands succeed.
