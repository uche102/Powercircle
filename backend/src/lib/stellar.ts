import { TextDecoder } from 'node:util';
import {
  Account, Asset, BASE_FEE, Horizon, Keypair, Memo, Networks, Operation, TransactionBuilder,
  type Transaction,
} from '@stellar/stellar-sdk';
import type { Payment, Provider } from '../types.js';
import { DomainError } from './errors.js';
import { assertQuoteMatchesPayment } from './quotes.js';
import { formatStellarUnits, normalizeStellarAmount } from './xlm.js';

export { normalizeStellarAmount } from './xlm.js';

const network = (process.env.STELLAR_NETWORK || 'testnet').trim().toLowerCase();
const horizonUrl = process.env.STELLAR_HORIZON_URL || 'https://horizon-testnet.stellar.org';
const passphrase = (process.env.STELLAR_NETWORK_PASSPHRASE || Networks.TESTNET).trim();

export function isStellarTestnetConfig(networkName: string, networkPassphrase: string): boolean {
  return networkName.trim().toLowerCase() === 'testnet' && networkPassphrase.trim() === Networks.TESTNET;
}

export const stellarConfig = {
  network,
  horizonUrl,
  passphrase,
  enabled: isStellarTestnetConfig(network, passphrase),
};

function server() {
  if (!stellarConfig.enabled) throw new DomainError('Stellar payments are disabled. Configure STELLAR_NETWORK=testnet and the Stellar Testnet passphrase.', 503);
  return new Horizon.Server(horizonUrl);
}

export const TESTNET_DEMO_RECEIVER = 'GD2TT34PIOZN25CHPVA2JNU5UKHDTS2SA6T4K6KXJTLPCGBRX347JZB2';

/** Shared configured recipient is server-only; it can never be selected by a browser. */
export function assertTestnetDemoEnabled(enabled: boolean): void {
  if (!enabled) throw new DomainError('Shared demonstration payments are available only on Stellar Testnet.', 503);
}

export function testnetDemoDestination(): string {
  assertTestnetDemoEnabled(stellarConfig.enabled);
  const destination = (process.env.STELLAR_TESTNET_DEMO_RECEIVER || TESTNET_DEMO_RECEIVER).trim();
  if (!isValidStellarAddress(destination)) {
    throw new DomainError('STELLAR_TESTNET_DEMO_RECEIVER must be a valid Stellar public key configured for the Testnet demonstration.', 503);
  }
  return destination;
}

export function isValidStellarAddress(address: string) {
  try { Keypair.fromPublicKey(address); return true; } catch { return false; }
}

/** Route direct listing transfers to its configured Testnet address; otherwise use the disclosed shared demo recipient. */
export function providerTestnetDestination(provider: Pick<Provider, 'stellarPublicKey' | 'stellarNetwork' | 'stellarWalletVerified'>): string {
  if (!provider.stellarPublicKey) return testnetDemoDestination();
  if (!isValidStellarAddress(provider.stellarPublicKey) || provider.stellarNetwork !== 'testnet' || provider.stellarWalletVerified !== true) {
    throw new DomainError('The provider Testnet receiving wallet is invalid or not validated. Ask the provider to update it before transferring.', 409);
  }
  return provider.stellarPublicKey;
}

const walletChallengeOperation = 'powercircle-wallet-link';

/** Build an unsigned, non-submitted Testnet envelope that proves control of an account. */
export function prepareWalletOwnershipChallenge(publicKey: string, nonce: string): string {
  validateAddress(publicKey, 'Consumer address');
  if (!/^[a-f0-9]{64}$/.test(nonce)) throw new DomainError('Wallet challenge nonce is invalid.', 400);
  const transaction = new TransactionBuilder(new Account(publicKey, '0'), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.manageData({ name: walletChallengeOperation, value: nonce }))
    .setTimeout(300)
    .build();
  return transaction.toXDR();
}

/** Verifies the exact prepared challenge envelope and an Ed25519 signature by its claimed source wallet. */
export function verifyWalletOwnershipChallenge(publicKey: string, nonce: string, unsignedXdr: string, signedXdr: string): void {
  validateAddress(publicKey, 'Consumer address');
  let unsigned: Transaction;
  let signed: Transaction;
  try {
    const decodedUnsigned = TransactionBuilder.fromXDR(unsignedXdr, Networks.TESTNET);
    const decodedSigned = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
    if (!('source' in decodedUnsigned) || !('source' in decodedSigned)) throw new Error('fee bump');
    unsigned = decodedUnsigned;
    signed = decodedSigned;
  } catch {
    throw new DomainError('The wallet ownership signature is not a valid Stellar Testnet transaction.', 400);
  }
  if (unsigned.source !== publicKey || signed.source !== publicKey || signed.signatures.length === 0
    || unsigned.operations.length !== 1 || signed.operations.length !== 1
    || stellarTransactionHash(unsigned) !== stellarTransactionHash(signed)) {
    throw new DomainError('The signed wallet challenge does not match the account or prepared envelope.', 400);
  }
  const operation = signed.operations[0];
  if (!operation || operation.type !== 'manageData' || operation.name !== walletChallengeOperation
    || Buffer.from(operation.value ?? []).toString('utf8') !== nonce) {
    throw new DomainError('The signed wallet challenge payload does not match.', 400);
  }
  const keypair = Keypair.fromPublicKey(publicKey);
  const hash = signed.hash();
  const validSignature = signed.signatures.some((decorated) => {
    try { return keypair.verify(hash, decorated.signature.toBytes()); } catch { return false; }
  });
  if (!validSignature) throw new DomainError('The wallet signature does not prove control of the supplied public address.', 403);
}

function validateAddress(address: string, label: string) {
  if (!isValidStellarAddress(address)) throw new DomainError(`${label} is not a valid Stellar public address.`, 400);
}

/** Horizon/SDK versions can expose text memos as strings or UTF-8 bytes. */
export function memoText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Uint8Array) return new TextDecoder().decode(value);
  return '';
}

function canonicalAmountMatches(actual: string, expected: string): boolean {
  try { return normalizeStellarAmount(actual) === normalizeStellarAmount(expected); } catch { return false; }
}

function validatePaymentRouting(payment: Payment) {
  if (payment.demo || payment.network !== 'testnet' || payment.asset !== 'XLM') throw new DomainError('This record is not an optional Stellar Testnet XLM payment.', 409);
  const hasQuoteSnapshot = Boolean(payment.stellarQuoteId || payment.stellarQuoteCreatedAt || payment.stellarQuoteExpiresAt
    || payment.stellarQuotedXlm || payment.stellarNgNPerXlm);
  const legacyDirectSubmission = payment.paymentType === 'direct' && !payment.stellarQuoteId && Boolean(payment.stellarTxHash);
  const unquotedWalletTransfer = payment.paymentType === 'direct' && !payment.requestId && !payment.planId
    && !payment.planName && payment.amountNGN == null && !hasQuoteSnapshot;
  if (payment.paymentType === 'direct' && payment.requestId) {
    throw new DomainError('A direct payment cannot contain a connection request ID.', 409);
  }
  if (payment.paymentType === 'direct' && !legacyDirectSubmission && !unquotedWalletTransfer
    && (!payment.planId || !payment.planName || payment.amountNGN == null || !hasQuoteSnapshot)) {
    throw new DomainError('A plan-based direct payment requires a complete backend NGN quotation.', 409);
  }
  if (payment.paymentType !== 'direct' && !payment.requestId) {
    throw new DomainError('Request-linked payments require their original request ID.', 409);
  }
  // Quoted payments are bound for the whole lifecycle. Expiry is enforced by
  // the submission route, not by reconciliation of an existing chain hash.
  if (hasQuoteSnapshot) assertQuoteMatchesPayment(payment, { enforceExpiry: false });
  if (!payment.stellarSource || !payment.stellarDestination || !payment.stellarMemo) throw new DomainError('Payment is missing Stellar routing details.', 409);
  validateAddress(payment.stellarSource, 'Consumer address');
  validateAddress(payment.stellarDestination, 'Provider address');
  if (new TextEncoder().encode(payment.stellarMemo).length > 28) throw new DomainError('The Stellar payment memo must be at most 28 UTF-8 bytes.', 400);
}

export function stellarTransactionHash(transaction: Transaction): string {
  return Buffer.from(transaction.hash()).toString('hex');
}

function validHash(value: string) {
  if (!/^[a-fA-F0-9]{64}$/.test(value)) throw new DomainError('The Stellar transaction hash is invalid.', 400);
  return value.toLowerCase();
}

export async function prepareStellarPayment(payment: Payment, horizon: Horizon.Server = server()) {
  validatePaymentRouting(payment);
  if (payment.paymentType === 'direct' && payment.planId && !payment.stellarQuoteId) {
    throw new DomainError('Prepare a plan-based direct payment from a backend NGN quotation.', 409);
  }
  if (payment.stellarQuoteId) {
    assertQuoteMatchesPayment(payment, { quoteId: payment.stellarQuoteId });
  }
  let account;
  try { account = await horizon.loadAccount(payment.stellarSource!); }
  catch { throw new DomainError('The consumer Testnet account could not be loaded. Fund it through VARIAL or Friendbot first.', 409); }
  let baseFee: string;
  try {
    baseFee = String(await horizon.fetchBaseFee().catch(() => BASE_FEE));
    if (!/^\d+$/.test(baseFee) || BigInt(baseFee) <= 0n) throw new Error('invalid base fee');
  } catch {
    throw new DomainError('Horizon returned an invalid Stellar network fee estimate.', 502);
  }
  let transaction: Transaction;
  try {
    transaction = new TransactionBuilder(account, { fee: baseFee, networkPassphrase: passphrase })
      .addOperation(Operation.payment({ destination: payment.stellarDestination!, asset: Asset.native(), amount: normalizeStellarAmount(payment.amountAsset) }))
      .addMemo(Memo.text(payment.stellarMemo!))
      .setTimeout(300)
      .build();
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new DomainError('The Stellar transaction could not be prepared. Check the amount, destination and memo.', 400);
  }
  const feeStroops = stellarTransactionFeeStroops(transaction);
  return {
    paymentId: payment.id,
    unsignedXdr: transaction.toXDR(),
    txHash: stellarTransactionHash(transaction),
    network: 'testnet' as const,
    networkPassphrase: passphrase,
    destination: payment.stellarDestination!,
    source: payment.stellarSource!,
    asset: 'XLM' as const,
    amount: payment.amountAsset,
    memo: payment.stellarMemo!,
    networkFee: formatStellarUnits(feeStroops),
    networkFeeStroops: feeStroops,
  };
}

export function stellarTransactionAmount(transaction: Transaction): string {
  const operation = transaction.operations[0];
  if (!operation || operation.type !== 'payment') throw new DomainError('The transaction does not contain a payment operation.', 400);
  return normalizeStellarAmount(operation.amount);
}

export function stellarTransactionFeeStroops(transaction: Transaction): string {
  try {
    if (typeof transaction.fee === 'number' && !Number.isSafeInteger(transaction.fee)) throw new Error('unsafe fee');
    const fee = BigInt(transaction.fee);
    if (fee <= 0n) throw new Error('non-positive fee');
    return fee.toString();
  } catch {
    throw new DomainError('The signed transaction has an invalid network fee.', 400);
  }
}

/** Decode and validate the exact semantic payment before any network submission. */
export function decodeAndValidateStellarPayment(payment: Payment, signedXdr: string): Transaction {
  validatePaymentRouting(payment);
  let transaction: ReturnType<typeof TransactionBuilder.fromXDR>;
  try { transaction = TransactionBuilder.fromXDR(signedXdr, passphrase); }
  catch { throw new DomainError('The signed transaction could not be decoded for Testnet.', 400); }
  // Fee-bump transactions have different source/memo fields and are not accepted.
  if (!('source' in transaction) || !('memo' in transaction)) throw new DomainError('Fee-bump transactions are not supported for this payment flow.', 400);
  const operation = transaction.operations[0];
  if (transaction.source !== payment.stellarSource || transaction.operations.length !== 1 || !operation || operation.type !== 'payment') throw new DomainError('Signed transaction does not match the requested payment.', 400);
  const paymentOperation = operation as typeof operation & { source?: string };
  if (paymentOperation.source && paymentOperation.source !== payment.stellarSource) throw new DomainError('Signed transaction operation source does not match.', 400);
  if (operation.destination !== payment.stellarDestination || operation.asset?.isNative() !== true || normalizeStellarAmount(operation.amount) !== normalizeStellarAmount(payment.amountAsset)) throw new DomainError('Signed transaction amount, asset or destination does not match.', 400);
  if (transaction.memo?.type !== 'text' || memoText(transaction.memo.value) !== payment.stellarMemo) throw new DomainError('Signed transaction memo does not match the payment reference.', 400);
  if (payment.stellarNetworkFeeStroops && stellarTransactionFeeStroops(transaction) !== payment.stellarNetworkFeeStroops) {
    throw new DomainError('Signed transaction network fee does not match the backend-prepared transaction.', 409);
  }
  return transaction;
}

export interface StellarPaymentOutcome {
  status: 'Verified' | 'Failed' | 'Verification pending';
  txHash: string;
  ledger?: number;
  message: string;
}

interface HorizonTransactionLike {
  hash: string;
  successful: boolean;
  source_account: string;
  memo?: unknown;
  memo_bytes?: unknown;
  ledger?: number | string;
}

interface HorizonOperationLike {
  type: string;
  from?: string;
  to?: string;
  amount?: string;
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
}

interface Inspection extends StellarPaymentOutcome {
  found: boolean;
  canSubmit: boolean;
}

function isNotFound(error: unknown) {
  const candidate = error as { response?: { status?: number }; status?: number; statusCode?: number };
  return candidate?.response?.status === 404 || candidate?.status === 404 || candidate?.statusCode === 404;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Horizon could not be reached.';
}

function decodeHorizonMemoBase64(value: string): string | undefined {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value) || value.length % 4 === 1) return undefined;
  const unpadded = value.replace(/=+$/, '');
  const padded = value + '='.repeat((4 - value.length % 4) % 4);
  try {
    const bytes = Buffer.from(padded, 'base64');
    if (!bytes.length || bytes.toString('base64').replace(/=+$/, '') !== unpadded) return undefined;
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch { return undefined; }
}

function horizonMemoMatches(record: HorizonTransactionLike, expected: string): boolean {
  // Horizon's canonical memo text is normally returned as UTF-8, while
  // memo_bytes is Base64. Some explorers/proxies expose the Base64 value in
  // memo as well, so accept only an exact match after decoding either field.
  const candidates = [record.memo, record.memo_bytes]
    .filter((value): value is string | Uint8Array => value !== undefined && value !== null);
  return candidates.some((value) => {
    const text = memoText(value);
    return text === expected || decodeHorizonMemoBase64(text) === expected;
  });
}

function pending(txHash: string, message: string): Inspection {
  return { status: 'Verification pending', txHash, message, found: false, canSubmit: true };
}

/** Fetch canonical Horizon evidence; never use a VARIAL result as proof. */
async function inspectCanonical(payment: Payment, txHash: string, horizon: Horizon.Server): Promise<Inspection> {
  const hash = validHash(txHash);
  let record: HorizonTransactionLike;
  try {
    record = await horizon.transactions().transaction(hash).call() as unknown as HorizonTransactionLike;
  } catch (error) {
    if (isNotFound(error)) return pending(hash, 'Horizon has no canonical transaction for this hash yet. The submission outcome is still unknown.');
    return { ...pending(hash, `Horizon could not confirm this transaction: ${errorMessage(error)}`), canSubmit: false };
  }
  if (record.hash !== hash) throw new DomainError('Horizon returned a different transaction hash.', 502);
  if (record.source_account !== payment.stellarSource || !horizonMemoMatches(record, payment.stellarMemo!)) throw new DomainError('Canonical Horizon transaction source or memo does not match this payment.', 502);
  const ledger = Number(record.ledger);
  const ledgerValid = Number.isSafeInteger(ledger) && ledger > 0;
  if (record.successful === false) return { status: 'Failed', txHash: hash, ledger: ledgerValid ? ledger : undefined, message: 'Horizon confirms that this transaction failed on Stellar Testnet.', found: true, canSubmit: false };
  if (record.successful !== true || !ledgerValid) return { ...pending(hash, 'Horizon has not supplied a successful transaction and ledger yet.'), found: true, canSubmit: false };

  let operations: HorizonOperationLike[];
  try {
    const page = await horizon.operations().forTransaction(hash).limit(10).call();
    operations = page.records as unknown as HorizonOperationLike[];
  } catch (error) {
    return { ...pending(hash, `The transaction exists, but its payment operation could not be verified: ${errorMessage(error)}`), found: true, canSubmit: false };
  }
  if (operations.length !== 1) throw new DomainError('Canonical Horizon transaction does not contain exactly one payment operation.', 502);
  const operation = operations[0];
  if (!operation || operation.type !== 'payment' || operation.from !== payment.stellarSource || operation.to !== payment.stellarDestination
    || operation.asset_type !== 'native' || operation.asset_code || operation.asset_issuer
    || !operation.amount || !canonicalAmountMatches(operation.amount, payment.amountAsset)) {
    throw new DomainError('Canonical Horizon payment destination, source, asset or amount does not match this payment.', 502);
  }
  return { status: 'Verified', txHash: hash, ledger, message: 'Canonical Horizon transaction and payment operation verified on Stellar Testnet.', found: true, canSubmit: false };
}

function publicOutcome(outcome: Inspection): StellarPaymentOutcome {
  return { status: outcome.status, txHash: outcome.txHash, ledger: outcome.ledger, message: outcome.message };
}

/** Reconcile only the hash stored by the backend, never a frontend-supplied hash. */
export async function reconcileStellarPayment(payment: Payment, horizon: Horizon.Server = server()): Promise<StellarPaymentOutcome> {
  validatePaymentRouting(payment);
  if (!payment.stellarTxHash) throw new DomainError('This payment has no backend-recorded transaction hash to reconcile.', 409);
  const txHash = validHash(payment.stellarTxHash);
  if (payment.stellarPreparedHash && payment.stellarPreparedHash !== txHash) throw new DomainError('The stored prepared and submitted transaction hashes do not match.', 409);
  return publicOutcome(await inspectCanonical(payment, txHash, horizon));
}

/**
 * Submit the exact validated envelope if it is absent, then independently inspect
 * Horizon. Repeating the same signed envelope is safe; a different hash is not.
 */
export async function submitAndVerifyStellarPayment(payment: Payment, signedXdr: string, horizon: Horizon.Server = server()): Promise<StellarPaymentOutcome> {
  const transaction = decodeAndValidateStellarPayment(payment, signedXdr);
  if (transaction.signatures.length === 0) throw new DomainError('The transaction has no signatures. Sign it with VARIAL before submission.', 400);
  const txHash = stellarTransactionHash(transaction);
  if (payment.stellarPreparedHash && payment.stellarPreparedHash !== txHash) throw new DomainError('Signed transaction is not the exact transaction prepared by the backend.', 409);
  if (payment.stellarTxHash && payment.stellarTxHash !== txHash) throw new DomainError('Signed transaction hash does not match the backend-recorded hash.', 409);
  if (payment.status === 'Refunded') throw new DomainError('A refunded payment cannot be submitted again.', 409);

  const before = await inspectCanonical(payment, txHash, horizon);
  if (before.found || !before.canSubmit) return publicOutcome(before);
  try {
    const submitted = await horizon.submitTransaction(transaction);
    if (submitted.hash !== txHash) throw new DomainError('Horizon submission returned a different transaction hash.', 502);
  } catch (error) {
    // A timeout or rejection can be followed by a successful submission. Always
    // inspect the canonical hash before deciding whether it is safe to retry.
    const after = await inspectCanonical(payment, txHash, horizon);
    if (after.found || !after.canSubmit) return publicOutcome(after);
    return publicOutcome(pending(txHash, `Stellar submission was not confirmed: ${errorMessage(error)}. No verified payment was recorded.`));
  }
  return publicOutcome(await inspectCanonical(payment, txHash, horizon));
}
