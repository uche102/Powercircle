# PowerCircle Payments contract

This is Soroban/Rust source for an **audit and reference layer**, not a token-transfer contract. It records:

- a consumer's purchase request and provider/reference/amount/asset;
- request lifecycle transitions with consumer/provider/admin authorization;
- Stellar transaction hashes and payment-reference states;
- events for transparent off-chain indexing.

It deliberately does **not** transfer naira, settle USDC, or prove electricity delivery. The backend remains the system of record for marketplace requests and verifies Stellar transactions before marking them verified.

## Build

Use Stellar CLI v30.1.0 (or a compatible newer release) and a current Rust toolchain with the `wasm32v1-none` target. The crate pins `soroban-sdk` 30.1.0; keep the CLI major version compatible with the SDK and the target network protocol.

```bash
cd contracts/powercircle-payments
rustup target add wasm32v1-none
stellar contract build
```

The build should produce `target/wasm32v1-none/release/powercircle_payments.wasm`. Do not substitute `cargo build` for the Soroban contract build.

## Testnet deployment (not performed by this repository)

Create/fund a Testnet identity using your local Stellar CLI configuration, then deploy with an administrator public identity:

```bash
stellar contract deploy \
  --wasm target/wasm32v1-none/release/powercircle_payments.wasm \
  --source-account YOUR_TESTNET_IDENTITY \
  --network testnet \
  -- --administrator YOUR_TESTNET_PUBLIC_KEY
```

Set `SOROBAN_CONTRACT_ID` and the Testnet RPC configuration in your deployment environment before invoking contract functions. Never put a secret key in frontend code or commit it to this repository. Contract invocation should use the appropriate consumer/provider/admin identity and authorization.

## Retention and review

Persistent entries use TTL extension calls as placeholders for a retention policy. Review TTL thresholds, storage rent, reference length limits, and authorization rules before a production deployment. Add contract tests and an independent security review before handling real value.
