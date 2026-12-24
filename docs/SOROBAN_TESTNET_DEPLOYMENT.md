# Deploy the PowerCircle Soroban audit contract to Testnet

This procedure deploys only to **Stellar Testnet**. The contract records request/payment references and lifecycle events; it does not transfer XLM or tokens, settle naira, prove electricity delivery, or pay a provider. A successful deployment is not a production release. Do not use Mainnet identities, secrets, or endpoints for this guide.

## Before you start

- Work from a trusted machine with a secure Stellar CLI keystore.
- Install Rust **1.91.0+**, the Stellar CLI **30.1.0+**, and the `wasm32v1-none` target. Keep the Soroban SDK/CLI major versions compatible.
- Have a Testnet admin identity. Testnet XLM is for network fees only; never paste a secret/recovery phrase into this repository, PowerCircle, a browser, or chat.
- Check the current CLI help (`stellar contract deploy --help`, `stellar contract invoke --help`) if flags or argument encoding differ in your installed compatible CLI release.

## Step 1 — Check the local toolchain

```bash
rustc --version
cargo --version
stellar --version
rustup target add wasm32v1-none
```

Confirm Rust is at least 1.91 and Stellar CLI is 30.1.0 or newer before proceeding.

## Step 2 — Test and build the contract

From the repository root:

```bash
cd contracts/powercircle-payments
cargo test
stellar contract build
ls -lh target/wasm32v1-none/release/powercircle_payments.wasm
sha256sum target/wasm32v1-none/release/powercircle_payments.wasm
```

Do not deploy if native tests or the WASM build fail. Save the WASM SHA-256 and tool versions in your deployment record. The WASM file is a build artifact; do not commit it unless the project explicitly requires checked-in release artifacts.

## Step 3 — Create or select a Testnet administrator identity

To make a new local Testnet identity and request faucet funding:

```bash
stellar keys generate powercircle-admin --network testnet --fund
stellar keys generate powercircle-consumer --network testnet --fund
stellar keys address powercircle-admin
stellar keys address powercircle-consumer
```

If you already have secure CLI identities, use their aliases instead. Treat the CLI keystore as sensitive. Record the **public** addresses only; never copy a secret key into app environment variables for deployment.

## Step 4 — Deploy and initialize the contract

From `contracts/powercircle-payments`, run:

```bash
ADMIN_ADDRESS="$(stellar keys address powercircle-admin)"
stellar contract deploy \
  --wasm target/wasm32v1-none/release/powercircle_payments.wasm \
  --source-account powercircle-admin \
  --network testnet \
  -- \
  --administrator "$ADMIN_ADDRESS"
```

The constructor requires the administrator to authorize initialization. Copy the contract ID and deployment transaction details from the CLI result. If the command fails, stop and inspect the error; do not retry with a different network or expose key material.

## Step 5 — Independently verify and record the deployment

Use Stellar Testnet RPC or a reputable Testnet explorer to confirm the contract ID, deploy transaction, network, and deployed WASM hash. Keep a deployment record containing:

- UTC deployment date/time;
- `testnet` and the passphrase `Test SDF Network ; September 2015`;
- contract ID and deployment transaction hash;
- WASM SHA-256 and CLI/Rust versions;
- administrator **public** address;
- who performed/reviewed the deployment.

Do not publish or store the admin secret in that record.

## Step 6 — Optional read-only application configuration

If you want the backend to read/reconcile this contract, set these values in the **backend service environment only**:

```text
STELLAR_RPC_URL=https://soroban-testnet.stellar.org
SOROBAN_CONTRACT_ID=<the contract ID returned by deploy>
```

Restart/redeploy the backend through its normal reviewed release process. The regular `/api/health` endpoint reports configuration; `/api/health/live` makes bounded, read-only requests to the configured Horizon root and Soroban RPC `getHealth` method. It returns HTTP 200 only when both respond for the expected Testnet network, or HTTP 503 with sanitized per-service status. It does not submit a transaction or verify a specific contract record. For example:

```bash
curl -i https://<backend-host>/api/health/live
```

These values do not make the contract pay a provider. Do not put them in `VITE_` frontend variables.

Backend-originated Soroban writes require a separately authorized operator key. Only configure `SOROBAN_OPERATOR_PUBLIC_KEY` and `SOROBAN_OPERATOR_SECRET` in a secret manager if that write path is intentionally enabled and reviewed. Never use a provider's payment wallet secret or a consumer secret as the operator key. A contract administrator is the only identity allowed to mark a payment reference Verified or Refunded. Do not perform production or Mainnet writes as part of this Testnet deployment guide.

## Step 7 — Optional Testnet smoke test

Use a clearly synthetic reference and Testnet-only identities. First inspect the installed CLI's exact argument format:

```bash
stellar contract invoke --help
```

A read call follows this shape (set the contract ID and reference first):

```bash
SOROBAN_CONTRACT_ID='<deployed contract ID>'
PURCHASE_REFERENCE='<existing request reference>'
stellar contract invoke \
  --id "$SOROBAN_CONTRACT_ID" \
  --source-account powercircle-admin \
  --network testnet \
  -- \
  get-request "$PURCHASE_REFERENCE"
```

A not-found response is expected until a request has been recorded. For a synthetic smoke test, use the consumer identity from Step 3 and a Testnet public address for the provider field (you may use the admin public address for this isolated demo):

```bash
SOROBAN_CONTRACT_ID='<deployed contract ID>'
CONSUMER_ADDRESS="$(stellar keys address powercircle-consumer)"
PROVIDER_ADDRESS="$(stellar keys address powercircle-admin)"
PURCHASE_REFERENCE="test-$(date -u +%Y%m%d%H%M%S)"
PLAN_REFERENCE="test-plan"
stellar contract invoke \
  --id "$SOROBAN_CONTRACT_ID" \
  --source-account powercircle-consumer \
  --network testnet \
  -- \
  record-purchase-request \
  "$CONSUMER_ADDRESS" "$PROVIDER_ADDRESS" \
  "$PURCHASE_REFERENCE" "$PLAN_REFERENCE" 1000 XLM
```

Read the request back with `get-request "$PURCHASE_REFERENCE"`. To test payment references, use the contract functions and authorization requirements from `contracts/powercircle-payments/README.md`; create a Testnet request before recording a payment reference. Do not pass a made-up Stellar transaction hash as verified evidence. Run the authorization, invalid-transition, idempotency, and replay checks in the contract README before relying on the audit state. If your installed CLI requires named argument syntax, follow `stellar contract invoke --help` and keep the same argument values/order.

## Step 8 — Keep the demo boundary clear

The contract is an audit/reference layer, not a payment processor. Keep any consumer XLM transfer on the explicitly reviewed Stellar Testnet flow and verify it independently through Horizon. Soroban reference state and Horizon payment evidence are separate. A Soroban record alone does not show that a wallet transferred funds, a provider received funds, naira was settled, an account was verified, or electricity was delivered.
