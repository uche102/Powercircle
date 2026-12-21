import { TextDecoder } from 'node:util';
import {
  Asset, BASE_FEE, Horizon, Keypair, Memo, Networks, Operation, TransactionBuilder,
  type Transaction,
} from '@stellar/stellar-sdk';
import type { Payment } from '../types.js';
import { DomainError } from './errors.js';

const network = process.env.STELLAR_NETWORK || 'testnet';
const horizonUrl = process.env.STELLAR_HORIZON_URL || 'https://horizon-testnet.stellar.org';
const passphrase = process.env.STELLAR_NETWORK_PASSPHRASE || Networks.TESTNET;

export const stellarConfig = {
  network,
  horizonUrl,
  passphrase,
  enabled: network === 'testnet',
};

function server() {
  if (!stellarConfig.enabled) throw new DomainError('Stellar payments are disabled. Configure STELLAR_NETWORK=testnet.', 503);
  return new Horizon.Server(horizonUrl);
}

function validateAddress(address: string, label: string) {
  try { Keypair.fromPublicKey(address); } catch { throw new DomainError(`${label} is not a valid Stellar public address.`, 400); }
}

/** Horizon/SDK versions can expose text memos as strings or UTF-8 bytes. */
export function memoText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Uint8Array) return new TextDecoder().decode(value);
  return '';
}

function amount(value: string): string {
  if (!/^\d+(\.\d{1,7})?$/.test(value)) throw new DomainError('Enter a positive Stellar amount with at most seven decimal places.', 400);
  const [whole, fraction = ''] = value.split('.');
  const normalizedWhole = whole.replace(/^0+/, '') || '0';
  const normalizedFraction = fraction.padEnd(7, '0');
  const scaled = BigInt(normalizedWhole + normalizedFraction);
  if (scaled <= 0n || scaled > 9223372036854775807n) throw new DomainError('Enter a positive Stellar amount within the network limit.', 400);
  // SDK decoding may return 1.0000000 while the form supplied 1. Compare exact
  // seven-decimal values rather than loosely converting through floating point.
  return `${normalizedWhole}.${normalizedFraction}`;
}

export async function prepareStellarPayment(payment: Payment) {
  if (!payment.stellarSource || !payment.stellarDestination || !payment.stellarMemo) throw new DomainError('Payment is missing Stellar routing details.', 409);
  validateAddress(payment.stellarSource, 'Consumer address');
  validateAddress(payment.stellarDestination, 'Provider address');
  const horizon = server();
  let account;
  try { account = await horizon.loadAccount(payment.stellarSource); }
  catch { throw new DomainError('The consumer Testnet account could not be loaded. Fund it through Freighter or Friendbot first.', 409); }
  const transaction = new TransactionBuilder(account, { fee: String(await horizon.fetchBaseFee().catch(() => BASE_FEE)), networkPassphrase: passphrase })
    .addOperation(Operation.payment({ destination: payment.stellarDestination, asset: Asset.native(), amount: amount(payment.amountAsset) }))
    .addMemo(Memo.text(payment.stellarMemo))
    .setTimeout(300)
    .build();
  return {
    paymentId: payment.id,
    unsignedXdr: transaction.toXDR(),
    network: 'testnet',
    networkPassphrase: passphrase,
    destination: payment.stellarDestination,
    amount: payment.amountAsset,
    memo: payment.stellarMemo,
  };
}

/** Decode and validate the exact payment before any network submission. */
export function decodeAndValidateStellarPayment(payment: Payment, signedXdr: string): Transaction {
  if (!payment.stellarSource || !payment.stellarDestination || !payment.stellarMemo) throw new DomainError('Payment is missing Stellar routing details.', 409);
  let transaction: ReturnType<typeof TransactionBuilder.fromXDR>;
  try { transaction = TransactionBuilder.fromXDR(signedXdr, passphrase); }
  catch { throw new DomainError('The signed transaction could not be decoded for Testnet.', 400); }
  // Fee-bump transactions have different source/memo fields and are not accepted.
  if (!('source' in transaction) || !('memo' in transaction)) throw new DomainError('Fee-bump transactions are not supported for this payment flow.', 400);
  const operation = transaction.operations[0];
  if (transaction.source !== payment.stellarSource || transaction.operations.length !== 1 || !operation || operation.type !== 'payment') throw new DomainError('Signed transaction does not match the requested payment.', 400);
  if (operation.destination !== payment.stellarDestination || operation.asset?.isNative() !== true || amount(operation.amount) !== amount(payment.amountAsset)) throw new DomainError('Signed transaction amount, asset or destination does not match.', 400);
  if (transaction.memo?.type !== 'text' || memoText(transaction.memo.value) !== payment.stellarMemo) throw new DomainError('Signed transaction memo does not match the payment reference.', 400);
  return transaction;
}

export async function submitAndVerifyStellarPayment(payment: Payment, signedXdr: string) {
  if (payment.status === 'Verified' && payment.stellarTxHash) return { txHash: payment.stellarTxHash, ledger: payment.ledger };
  const transaction = decodeAndValidateStellarPayment(payment, signedXdr);
  const horizon = server();
  try {
    const submitted = await horizon.submitTransaction(transaction);
    // Fetch the canonical transaction rather than trusting the submission response alone.
    const record = await horizon.transactions().transaction(submitted.hash).call();
    if (record.successful !== true || record.hash !== submitted.hash) throw new DomainError('Stellar did not confirm a successful matching transaction.', 502);
    if (record.source_account !== payment.stellarSource || record.memo !== payment.stellarMemo) throw new DomainError('Verified transaction does not match the payment reference.', 502);
    return { txHash: submitted.hash, ledger: Number(record.ledger ?? submitted.ledger) };
  } catch (error) {
    if (error instanceof DomainError) throw error;
    const message = error instanceof Error ? error.message : 'Stellar payment could not be verified.';
    throw new DomainError(`Stellar payment was not verified: ${message}`, 502);
  }
}
