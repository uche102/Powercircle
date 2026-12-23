# PowerCircle Payments contract

This is Soroban/Rust source for an **audit and reference layer**, not a token-transfer contract. For the full hands-on Testnet-only deployment walkthrough, see [`../../docs/SOROBAN_TESTNET_DEPLOYMENT.md`](../../docs/SOROBAN_TESTNET_DEPLOYMENT.md). It records:

- a consumer's purchase request, provider, selected plan reference, amount and asset;
- role-checked request lifecycle transitions;
- Stellar transaction hashes and explicit payment-reference states;
- purchase, request and payment events for off-chain indexing.

It deliberately does **not** transfer naira, settle USDC, or prove electricity delivery. The backend remains the marketplace system of record and independently verifies Stellar transactions before marking a payment verified.

## Current status

The source includes native unit tests for plan binding, authorization, lifecycle transitions, payment state transitions, idempotent retries, transaction-hash replay and unresolved-payment cancellation. **No contract build, deployment, or real Testnet invocation is claimed by this document.** Run the commands below in an environment with the required toolchain and record the actual results before deploying.

## Compatible toolchain

- Rust **1.91.0 or newer** (the Soroban SDK 30.1.0 workspace declares this minimum).
- Stellar CLI **30.1.0** or a compatible release; SDK 30 requires CLI 30+.
- Rust target `wasm32v1-none`.
- Keep the SDK major aligned with the Testnet protocol. The crate pins `soroban-sdk = "30.1.0"`.

```bash
cd contracts/powercircle-payments
rustup target add wasm32v1-none
cargo test
stellar contract build
```

`cargo test` runs native tests. It is not a substitute for the Soroban WASM build. The expected build output is:

```text
target/wasm32v1-none/release/powercircle_payments.wasm
```

The crate uses both `lib` and `cdylib` crate types so native tests and the contract build can use the same source.

## Contract rules

### Request lifecycle

`Pending`, `Accepted`, `Rejected`, `Active`, `Completed`, and `Cancelled` are the only request states. The consumer can only cancel their own request. The provider can accept/reject a pending request and perform the documented provider transitions. The administrator can perform any valid transition. Invalid or repeated transitions are rejected.

A request with a pending, submitted, or verified payment cannot be rejected or cancelled until that payment is failed or refunded. This is an audit-state consistency rule; it does not assert physical connection or supply.

### Payment references

`record_payment_reference` accepts a consumer or administrator operator. Only the administrator can set `Verified` or `Refunded`. New payment references require an `Accepted` or `Active` request. Payment transitions are:

```text
Pending -> Submitted | VerificationPending | Failed
Submitted -> VerificationPending | Verified | Failed
VerificationPending -> Verified | Failed
Verified -> Refunded
```

`Pending` has an empty hash. Every other state, including `VerificationPending`, requires a 64-character transaction hash. A hash is immutable after assignment, and the transaction index prevents the same hash from being attached to another reference. Exact repeated status/hash calls are idempotent and do not emit another event. Failed and refunded records do not reopen into a new submission.

`record_purchase_request` now takes an explicit `plan` argument after `reference`; this is a source-level API change for the undeployed contract. Rebuild and redeploy if an earlier contract was ever deployed elsewhere.

## Testnet deployment procedure (manual)

Use a local Stellar CLI identity and its secure keystore. Never put a secret key in frontend code, shell history, documentation, or this repository. A Testnet identity and funds are required; no real wallet secret is included here.

```bash
# Create/fund a local Testnet identity using the CLI's secure keystore.
stellar keys generate powercircle-admin --network testnet --fund
stellar keys generate powercircle-consumer --network testnet --fund

# Deploy from the directory containing Cargo.toml.
cd contracts/powercircle-payments
stellar contract deploy \
  --wasm target/wasm32v1-none/release/powercircle_payments.wasm \
  --source-account powercircle-admin \
  --network testnet \
  -- \
  --administrator YOUR_ADMIN_PUBLIC_KEY
```

Save the returned contract ID and the exact WASM hash in your deployment record. Configure the Testnet RPC endpoint through your local CLI environment; do not hardcode credentials or a mainnet passphrase. Verify the contract ID and WASM hash independently through Stellar RPC/a block explorer before invoking it.

Example read/invoke shape (replace all placeholders and check `stellar contract invoke --help` for the installed CLI's argument and enum encoding):

```bash
stellar contract invoke \
  --id "$SOROBAN_CONTRACT_ID" \
  --source-account powercircle-consumer \
  --network testnet \
  -- \
  get-request "$PURCHASE_REFERENCE"
```

For a write, use the appropriate consumer/provider/admin identity and the exact function arguments, including the new `plan` argument. Do not invoke a payment reference as though it were a token transfer.

## Testnet validation checklist

1. Build and run the native tests; save the tool versions and WASM hash.
2. Deploy only to Testnet and record the contract ID, administrator public identity, RPC endpoint and transaction hash.
3. Create a demonstration purchase with a known plan/reference; read it back and inspect its event.
4. Try an unauthorized lifecycle operator, an invalid transition, an empty plan, a non-positive amount and a malformed hash; each must fail without changing state.
5. Submit a payment reference, repeat the identical call, then try a different hash for the same reference and the same hash for another reference. Replays must fail or be idempotent as documented; no hash may be overwritten.
6. Have only the administrator verify/refund. Confirm failed and pending states are not represented as verified.
7. Extend/review TTL thresholds and storage rent for the chosen retention policy before any production use.

## Retention and security review

Persistent entries use TTL extension calls as placeholders for a retention policy. Review TTL thresholds, storage rent, reference length limits, authorization rules and event indexing before a production deployment. Add independent security review and a verified build/attestation process before handling real value.
