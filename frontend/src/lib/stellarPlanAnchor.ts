import {
  Account,
  BASE_FEE,
  Horizon,
  Networks,
  Operation,
  TransactionBuilder,
  type Transaction,
} from '@stellar/stellar-sdk';
import { signVarialTransaction, TESTNET_PASSPHRASE } from './varialWallet';
import { PLAN_ANCHOR_FEE_STROOPS, PLAN_DATA_KEY, TESTNET_HORIZON_URL } from './stellarPlanAnchorConstants';

export { PLAN_ANCHOR_FEE_STROOPS, PLAN_DATA_KEY, TESTNET_HORIZON_URL };

export interface PlanForAnchor {
  appliances: Array<{
    name: string;
    watts: number;
    hoursPerDay: number;
    quantity: number;
    backup: boolean;
  }>;
  tariffNGN: number;
}

export interface PlanCommitment {
  commitment: string;
  salt: string;
  createdAt: string;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function fromHex(value: string): Uint8Array {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) throw new Error('Invalid plan proof salt.');
  return Uint8Array.from(value.match(/.{2}/g) ?? [], (pair) => Number.parseInt(pair, 16));
}

function canonicalPlan(plan: PlanForAnchor): string {
  const appliances = plan.appliances
    .map(({ name, watts, hoursPerDay, quantity, backup }) => ({
      name: name.trim(), watts, hoursPerDay, quantity, backup,
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.watts - b.watts || a.hoursPerDay - b.hoursPerDay || a.quantity - b.quantity);
  return JSON.stringify({ schema: 'powercircle-plan-v1', appliances, tariffNGN: plan.tariffNGN });
}

export async function createPlanCommitment(plan: PlanForAnchor): Promise<PlanCommitment> {
  if (!globalThis.crypto?.subtle || !globalThis.crypto?.getRandomValues) {
    throw new Error('This browser cannot create a secure private plan commitment.');
  }
  const saltBytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const payload = new TextEncoder().encode(canonicalPlan(plan));
  const bytes = new Uint8Array(saltBytes.length + payload.length);
  bytes.set(saltBytes, 0);
  bytes.set(payload, saltBytes.length);
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  return { commitment: toHex(digest), salt: toHex(saltBytes), createdAt: new Date().toISOString() };
}

/** Build one minimum-base-fee Manage Data operation; no payment or token transfer is included. */
export function buildPlanAnchorTransaction(account: Account, commitment: string): Transaction {
  if (!/^[0-9a-f]{64}$/i.test(commitment)) throw new Error('Plan commitment must be a 32-byte SHA-256 hash.');
  return new TransactionBuilder(account, {
    fee: PLAN_ANCHOR_FEE_STROOPS,
    networkPassphrase: TESTNET_PASSPHRASE,
  })
    .addOperation(Operation.manageData({ name: PLAN_DATA_KEY, value: commitment.toLowerCase() }))
    .setTimeout(60)
    .build();
}

export async function anchorPlanOnTestnet(address: string, plan: PlanForAnchor) {
  const planCommitment = await createPlanCommitment(plan);
  const server = new Horizon.Server(TESTNET_HORIZON_URL);
  const accountResponse = await server.loadAccount(address);
  const account = new Account(address, accountResponse.sequence);
  const transaction = buildPlanAnchorTransaction(account, planCommitment.commitment);
  const signed = await signVarialTransaction(transaction.toXDR(), {
    address,
    networkPassphrase: TESTNET_PASSPHRASE,
  });
  const signedTransaction = TransactionBuilder.fromXDR(signed.signedXdr, Networks.TESTNET) as Transaction;
  if (signedTransaction.source !== address || signedTransaction.operations.length !== 1 || signedTransaction.operations[0].type !== 'manageData') {
    throw new Error('The signed transaction does not match the requested plan anchor. Nothing was submitted.');
  }
  const signedOperation = signedTransaction.operations[0] as unknown as { name: string; value: Uint8Array };
  if (signedOperation.name !== PLAN_DATA_KEY || new TextDecoder().decode(signedOperation.value) !== planCommitment.commitment) {
    throw new Error('The signed data does not match this plan fingerprint. Nothing was submitted.');
  }
  if (signedTransaction.fee !== PLAN_ANCHOR_FEE_STROOPS) {
    throw new Error('The signed transaction fee changed. Nothing was submitted.');
  }
  const result = await server.submitTransaction(signedTransaction);
  return { ...planCommitment, transactionHash: result.hash, address };
}

/** Verify an exported proof file against the user's current locally held plan. */
export async function verifyPlanCommitment(plan: PlanForAnchor, proof: Pick<PlanCommitment, 'commitment' | 'salt'>): Promise<boolean> {
  if (!globalThis.crypto?.subtle) throw new Error('This browser cannot verify a plan commitment.');
  const saltBytes = fromHex(proof.salt);
  const payload = new TextEncoder().encode(canonicalPlan(plan));
  const bytes = new Uint8Array(saltBytes.length + payload.length);
  bytes.set(saltBytes, 0);
  bytes.set(payload, saltBytes.length);
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  return toHex(digest) === proof.commitment.toLowerCase();
}
