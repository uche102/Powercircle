# PowerCircle Hackathon Stellar Testnet Demonstration

**Execution date:** 2026-12-21 (UTC)  
**Scope:** Stellar Testnet demonstration only. Testnet XLM has no naira denomination or real monetary value.  
**Status:** **Blocked before contract compilation and live Testnet execution.** No deployment, wallet activity, transaction hash, or successful contract test is claimed.

## 1. Existing contract inspected

The existing source is `contracts/powercircle-payments/src/lib.rs`, with its crate configuration in `Cargo.toml` and procedures in `README.md`.

Its architecture was retained: it is an audit/reference layer for purchase requests, selected plan references, authorized lifecycle transitions, payment states, transaction-hash replay protection, and events. It does **not** transfer tokens, settle naira, or prove that electricity was delivered. No contract architecture replacement was made.

The backend and frontend contain the Stellar payment preparation/review/signing/submission/reconciliation flow. The inspected backend does not contain a Soroban contract client or contract deployment configuration beyond the optional `SOROBAN_CONTRACT_ID` environment placeholder. Phase 3 integration therefore remains to be implemented; source presence alone is not an on-chain integration.

## 2. Checks actually executed

| Check | Observed result |
| --- | --- |
| Native Rust installation | `rustc 1.95.0 (59807616e 2026-04-14)` and `cargo 1.95.0 (f2d3ce0bd 2026-03-21)` were installed in temporary sandbox storage from the checksum-verified npm package `@rust-sandbox/rust-1-95-x86_64-linux`. This is not a complete Soroban toolchain. |
| Target listing | `rustc --print target-list` includes `wasm32v1-none`. The target's standard-library component is not installed. |
| WASM target probe | A temporary `no_std` compile for `wasm32v1-none` failed with `E0463: can't find crate for core` and reported that the target may not be installed. No contract WASM was produced. |
| Native contract tests | `cargo test --offline` in a temporary copy failed during dependency resolution: `no matching package named soroban-sdk found`. No contract tests ran and no test pass is claimed. |
| Stellar CLI | `stellar` is not installed. The official CLI 30.1.0 release metadata and SHA-256 digest were inspected, but the binary download could not be completed because the release-asset hosts are unreachable from this sandbox. |
| GitHub Actions | `.github/workflows/soroban-contract.yml` was added for native tests and `stellar contract build`. The dispatched run `50890814590` failed before any job step because GitHub reported that the account is locked due to a billing issue. The workflow is now manual-only; it performs no deployment or wallet operation. |
| Offline application checks | `npm test` passed 30/30 tests in 3 files, and `npm run typecheck` passed for backend and frontend. These tests use mocked submission/reconciliation boundaries and do not prove live Horizon or Testnet behavior. |
| Testnet connectivity | Requests to Horizon Testnet, Soroban Testnet RPC, and Friendbot failed with TLS connection errors in this sandbox. |
| Freighter/browser | No Freighter executable, browser wallet session, or browser automation runtime is available. No wallet was connected or funded. |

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

Perform these steps in an environment with Rust, crates.io access, Stellar CLI, Testnet RPC/Horizon access, and a Freighter-enabled browser. Do not put secret keys in this repository, shell history, frontend code, or documentation.

1. **Build and test the unchanged contract.** Use Rust 1.95.0 or a newer compatible release, install `wasm32v1-none`, and install Stellar CLI 30.1.0 or a compatible later CLI:

   ```bash
   cd contracts/powercircle-payments
   rustup target add wasm32v1-none
   cargo test
   stellar contract build
   ```

   Save the actual test output and the SHA-256 of `target/wasm32v1-none/release/powercircle_payments.wasm`. The manually dispatched workflow `.github/workflows/soroban-contract.yml` can perform the same build/test steps after the repository Actions billing lock is resolved.

2. **Prepare Testnet identities and funds.** Create separate administrator, consumer, and provider Testnet identities using the CLI secure keystore or Freighter. Fund them with Friendbot or another legitimate Testnet faucet. Record public addresses only in the deployment record; keep secrets in the secure keystore/browser wallet.

3. **Deploy only to Testnet.** From the contract directory, deploy the built WASM with the administrator identity and the constructor's administrator public key. Save the actual contract ID, deployment transaction hash, WASM hash, RPC endpoint, and timestamp from the command output. Independently read the contract back through Soroban RPC or a block explorer before invoking it.

4. **Implement and test Phase 3 integration before relying on it.** Add a backend Soroban client using the deployed contract ID and authorized backend identity. Bind each purchase request to its contract reference, respect `require_auth`, enforce unique transaction hashes, and reconcile contract events with backend payment records. Add tests for authorization, duplicate hashes, pending/failed states, and event reconciliation. Do not treat a contract event or an on-chain payment as proof of electricity delivery.

5. **Run the consumer journey in Freighter.** Log in as the consumer, discover a provider, select a plan, and request service. Have the provider accept the request and configure a valid Testnet public destination. In the payment panel, choose a small explicitly labelled demonstration amount such as `0.001 XLM` (confirm sufficient Testnet funds for the network fee), review the source, destination, native XLM asset, amount, memo, plan, and Testnet passphrase, then sign with Freighter.

6. **Verify before displaying success.** Submit through the backend and independently fetch the canonical Horizon transaction and its payment operation. Update the dashboard only when the backend records `Verified`. Keep `Submitted` and `Verification pending` distinct from `Verified` and `Failed`; retry only the same signed envelope/hash and reconcile uncertain outcomes rather than creating duplicates.

7. **Record the Soroban reference and final evidence.** After the Phase 3 client is implemented and authorized, invoke the contract with the consumer/provider/administrator identity appropriate to the operation. Save the contract invocation hash, payment reference, contract event, Horizon transaction hash, ledger, and operation evidence in the deployment record. The consumer dashboard should show the verified transaction and contract reference without claiming physical delivery.

## 5. Remaining requirements

- Resolve the GitHub Actions billing lock or run the workflow on another authorized CI environment.
- Obtain the `wasm32v1-none` standard-library component and crates.io dependencies.
- Install Stellar CLI 30.1.0+ and verify its version and Testnet RPC configuration.
- Provide funded Testnet administrator, consumer, and provider identities and a Freighter-enabled browser.
- Implement and test the backend Soroban integration; no such live integration was completed in this run.
- Configure PostgreSQL and the backend deployment environment if the demonstration uses persistent storage.
- Record real hashes and evidence only after the corresponding commands succeed.
