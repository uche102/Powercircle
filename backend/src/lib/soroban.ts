import {
  Address, Contract, Keypair, Networks, StrKey, TransactionBuilder,
  nativeToScVal, scValToNative, xdr, rpc,
  type Transaction,
} from '@stellar/stellar-sdk';
import { AssembledTransaction } from '@stellar/stellar-sdk/contract';
import type { Payment, SorobanPaymentStatus } from '../types.js';
import { DomainError } from './errors.js';
import {
  optionalSorobanHash, sorobanReferenceForPayment, sorobanStatusFromContract,
  sorobanStatusToContract, validSorobanHash, validateSorobanReference,
} from './soroban-record.js';

/**
 * Soroban RPC is deliberately a separate boundary from Horizon. The small
 * interface also makes every network operation replaceable by an offline test.
 */
export interface SorobanRpc {
  getAccount(address: string): Promise<unknown>;
  simulateTransaction(transaction: Transaction): Promise<unknown>;
  getLatestLedger(): Promise<{ sequence: number }>;
  sendTransaction(transaction: Transaction): Promise<unknown>;
  getTransaction(hash: string): Promise<unknown>;
}

export interface SorobanConfig {
  network: string;
  passphrase: string;
  rpcUrl?: string;
  contractId?: string;
  operatorSecret?: string;
  operatorPublicKey?: string;
  timeoutMs: number;
}

export interface SorobanConfigStatus {
  configured: boolean;
  /** Whether this process has a secret capable of authorizing writes. */
  writeConfigured: boolean;
  network: string;
  missing: string[];
  message?: string;
}

function envConfig(env: NodeJS.ProcessEnv = process.env): SorobanConfig {
  const timeout = Number(env.SOROBAN_RPC_TIMEOUT_MS || 15000);
  return {
    network: env.STELLAR_NETWORK || 'testnet',
    passphrase: env.STELLAR_NETWORK_PASSPHRASE || Networks.TESTNET,
    rpcUrl: env.STELLAR_RPC_URL?.trim() || undefined,
    contractId: env.SOROBAN_CONTRACT_ID?.trim() || undefined,
    operatorSecret: env.SOROBAN_OPERATOR_SECRET?.trim() || undefined,
    operatorPublicKey: env.SOROBAN_OPERATOR_PUBLIC_KEY?.trim() || undefined,
    timeoutMs: Number.isSafeInteger(timeout) && timeout > 0 ? timeout : 15000,
  };
}

/** Configuration is inspected without reading or revealing a secret. */
export function sorobanConfigStatus(env: NodeJS.ProcessEnv = process.env): SorobanConfigStatus {
  const config = envConfig(env);
  const missing: string[] = [];
  if (config.network !== 'testnet' || config.passphrase !== Networks.TESTNET) missing.push('STELLAR_NETWORK=testnet and the Stellar Testnet passphrase');
  if (!config.rpcUrl) missing.push('STELLAR_RPC_URL');
  if (!config.contractId) missing.push('SOROBAN_CONTRACT_ID');
  if (config.rpcUrl) {
    try {
      const url = new URL(config.rpcUrl);
      if (!['https:', 'http:'].includes(url.protocol) || (url.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(url.hostname))) {
        missing.push('an HTTPS STELLAR_RPC_URL (HTTP is only for local development)');
      }
    } catch { missing.push('a valid STELLAR_RPC_URL'); }
  }
  let message: string | undefined;
  if (config.contractId) {
    try { new Contract(config.contractId); } catch { message = 'SOROBAN_CONTRACT_ID is not a valid Soroban contract address.'; missing.push('a valid SOROBAN_CONTRACT_ID'); }
  }
  const configured = missing.length === 0 && !message;
  return { configured, writeConfigured: configured && Boolean(config.operatorSecret), network: config.network, missing: [...new Set(missing)], message };
}

function requireConfig(write: boolean, supplied?: SorobanConfig, operatorProvided = false): SorobanConfig & { contractId: string; rpcUrl: string; operator?: Keypair } {
  const config = supplied ?? envConfig();
  const status = sorobanConfigStatus({
    ...process.env,
    STELLAR_NETWORK: config.network,
    STELLAR_NETWORK_PASSPHRASE: config.passphrase,
    STELLAR_RPC_URL: config.rpcUrl,
    SOROBAN_CONTRACT_ID: config.contractId,
  });
  const missing = [...status.missing];
  if (write && !operatorProvided && !config.operatorSecret && !config.operatorPublicKey) missing.push('SOROBAN_OPERATOR_SECRET (a Testnet administrator or consumer key held by the backend)');
  if (missing.length) throw new DomainError(`Soroban audit is not configured: ${missing.join(', ')}. No contract operation was attempted.`, 503);
  if (status.message) throw new DomainError(status.message, 503);
  let contract: Contract;
  try { contract = new Contract(config.contractId!); } catch { throw new DomainError('SOROBAN_CONTRACT_ID is not a valid Soroban contract address.', 503); }
  let operator: Keypair | undefined;
  if (write) {
    try {
      if (config.operatorSecret) operator = Keypair.fromSecret(config.operatorSecret);
      else if (!operatorProvided && config.operatorPublicKey) {
        // Public-key-only configuration is useful for read-only deployments, but
        // cannot authorize a write. Keep the error explicit rather than using a
        // dummy signer or a mainnet key.
        Keypair.fromPublicKey(config.operatorPublicKey);
        missing.push('SOROBAN_OPERATOR_SECRET is required for contract writes');
      }
    } catch { throw new DomainError('SOROBAN_OPERATOR_SECRET is not a valid Stellar Testnet secret key.', 503); }
    if (missing.length) throw new DomainError(`Soroban audit write authorization is not configured: ${missing.join(', ')}. No contract operation was attempted.`, 503);
    if (!operatorProvided && config.operatorPublicKey && operator?.publicKey() !== config.operatorPublicKey) throw new DomainError('SOROBAN_OPERATOR_PUBLIC_KEY does not match SOROBAN_OPERATOR_SECRET.', 503);
  }
  return { ...config, contractId: contract.contractId(), rpcUrl: config.rpcUrl!, operator };
}

function defaultRpc(config: SorobanConfig): SorobanRpc {
  return new rpc.Server(config.rpcUrl!, { timeout: config.timeoutMs }) as unknown as SorobanRpc;
}

function scString(value: string) { return xdr.ScVal.scvString(value); }
function scAddress(value: string) { return nativeToScVal(value, { type: 'address' }); }
function scI128(value: string | bigint | number) {
  try { return nativeToScVal(BigInt(value), { type: 'i128' }); }
  catch { throw new DomainError('Soroban contract amounts must be positive integer minor units.', 400); }
}
function scEnum(value: string) { return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(value)]); }

export const sorobanArgs = {
  string: scString,
  address: scAddress,
  i128: scI128,
  paymentStatus: (status: SorobanPaymentStatus) => scEnum(sorobanStatusToContract(status)),
};

export type SorobanMethod = 'record_purchase_request' | 'update_request_status' | 'record_payment_reference' | 'get_request' | 'get_payment';

export interface PreparedSorobanInvocation {
  contractId: string;
  method: SorobanMethod;
  source: string;
  write: boolean;
  unsignedXdr: string;
  invocationHash: string;
  networkPassphrase: string;
}

export interface PreparedSorobanPaymentReference extends PreparedSorobanInvocation {
  reference: string;
  paymentTxHash?: string;
  requestedStatus: SorobanPaymentStatus;
  signedXdr: string;
}

export interface SorobanOperationOutcome {
  status: SorobanPaymentStatus;
  invocationHash: string;
  ledger?: number;
  contractStatus?: SorobanPaymentStatus;
  event?: SorobanPaymentEvent;
  message: string;
  retryable: boolean;
}

export interface SorobanPaymentEvent {
  reference: string;
  contractId: string;
  invocationHash: string;
  operator?: string;
  status: SorobanPaymentStatus;
  paymentTxHash: string;
  ledger?: number;
}

export interface SorobanContractPayment {
  reference: string;
  paymentTxHash?: string;
  status: SorobanPaymentStatus;
}

export interface SorobanReconciliationOutcome {
  status: SorobanPaymentStatus;
  reference: string;
  contractId: string;
  paymentTxHash?: string;
  invocationHash?: string;
  invocationStatus?: SorobanPaymentStatus;
  ledger?: number;
  event?: SorobanPaymentEvent;
  message: string;
}

interface InvocationExpectation {
  contractId: string;
  method: SorobanMethod;
  source: string;
  args: xdr.ScVal[];
  write: boolean;
  requiredAuth: string;
}

function invocationParts(transaction: Transaction, expected: { contractId: string; method: SorobanMethod; source: string; args?: xdr.ScVal[] }) {
  if (transaction.source !== expected.source || transaction.operations.length !== 1) {
    throw new DomainError('Soroban transaction source or operation count does not match the prepared invocation.', 409);
  }
  const operation = transaction.operations[0] as any;
  if (operation?.type !== 'invokeHostFunction' || operation.func?.type !== 'hostFunctionTypeInvokeContract') {
    throw new DomainError('Soroban transaction must contain one invokeContract operation.', 409);
  }
  const invoke = operation.func.invokeContract ?? operation.func.value;
  let contractId = '';
  try { contractId = Address.fromScAddress(invoke.contractAddress).toString(); } catch { /* handled below */ }
  const method = invoke.functionName?.toString();
  if (contractId !== expected.contractId || method !== expected.method) {
    throw new DomainError('Soroban transaction targets a different contract or method.', 409);
  }
  if (expected.args) {
    const actual = invoke.args ?? [];
    if (actual.length !== expected.args.length || actual.some((value: xdr.ScVal, index: number) => value.toXdr('base64') !== expected.args![index].toXdr('base64'))) {
      throw new DomainError('Soroban transaction arguments do not match the prepared invocation.', 409);
    }
  }
  return { operation, invoke };
}

function credentialsAddress(credentials: any): string | undefined {
  if (!credentials) return undefined;
  if (credentials.type === 'sorobanCredentialsSourceAccount') return 'source-account';
  const address = credentials.type === 'sorobanCredentialsAddress' ? credentials.address
    : credentials.type === 'sorobanCredentialsAddressV2' ? credentials.addressV2
      : credentials.type === 'sorobanCredentialsAddressWithDelegates' ? credentials.addressWithDelegates?.addressCredentials : undefined;
  if (!address?.address) return undefined;
  try { return Address.fromScAddress(address.address).toString(); } catch { return undefined; }
}

function assertAuthorizationShape(assembled: AssembledTransaction<unknown>, expected: InvocationExpectation) {
  const operation = assembled.built?.operations[0] as any;
  const entries = operation?.auth ?? [];
  if (!entries.length) throw new DomainError(`Soroban simulation returned no authorization for ${expected.requiredAuth}; the invocation was not submitted.`, 409);
  const addresses = entries.map((entry: any) => credentialsAddress(entry.credentials)).filter(Boolean) as string[];
  const sourceAuthorized = addresses.includes('source-account') && expected.source === expected.requiredAuth;
  if (!sourceAuthorized && !addresses.includes(expected.requiredAuth)) {
    throw new DomainError(`Soroban authorization does not include ${expected.requiredAuth}; the invocation was not submitted.`, 409);
  }
  if (addresses.some((address) => address !== 'source-account' && address !== expected.requiredAuth)) {
    throw new DomainError('Soroban invocation requires an additional signer; the backend only supports a single authorized operator.', 409);
  }
}

function authorizationError(error: unknown): DomainError {
  if (error instanceof DomainError) return error;
  const message = error instanceof Error ? error.message : 'Soroban authorization was rejected.';
  return new DomainError(`Soroban authorization or signing failed: ${message} No verified payment was recorded.`, 409);
}

async function buildInvocation(input: {
  config?: SorobanConfig; rpc?: SorobanRpc; operator?: Keypair; method: SorobanMethod;
  args: xdr.ScVal[]; write: boolean; requiredAuth?: string;
}): Promise<{ assembled: AssembledTransaction<unknown>; config: SorobanConfig & { contractId: string; rpcUrl: string; operator?: Keypair }; expected: InvocationExpectation }> {
  const write = input.write;
  const config = requireConfig(write, input.config, Boolean(input.operator));
  const operator = input.operator ?? config.operator;
  const source = operator?.publicKey() ?? config.operatorPublicKey;
  if (write && (!operator || !source)) throw new DomainError('A backend Testnet operator key is required for this Soroban write.', 503);
  const requiredAuth = input.requiredAuth ?? source!;
  if (write && requiredAuth !== source) throw new DomainError('This adapter supports only the transaction source as the single Soroban authorizer.', 409);
  const expected: InvocationExpectation = { contractId: config.contractId, method: input.method, source: source!, args: input.args, write, requiredAuth };
  const server = input.rpc ?? defaultRpc(config);
  try {
    const assembled = await AssembledTransaction.buildWithOp(new Contract(config.contractId).call(input.method, ...input.args), {
      contractId: config.contractId, networkPassphrase: config.passphrase, rpcUrl: config.rpcUrl,
      server: server as any, publicKey: source, signTransaction: operator, signAuthEntry: operator,
      method: input.method, args: input.args, simulate: true, fee: '100', timeoutInSeconds: 300, parseResultXdr: scValToNative,
    });
    invocationParts(assembled.built!, expected);
    if (write) {
      assertAuthorizationShape(assembled, expected);
      const pending = assembled.needsNonInvokerSigningBy();
      if (pending.length) {
        if (pending.some((address) => address !== operator?.publicKey())) throw new DomainError('Soroban invocation requires another signer.', 409);
        await assembled.signAuthEntries({ address: operator!.publicKey() });
      }
      assertAuthorizationShape(assembled, expected);
      if (assembled.needsNonInvokerSigningBy().length) throw new DomainError('Soroban authorization is still unsigned; the invocation was not submitted.', 409);
    }
    return { assembled, config, expected };
  } catch (error) {
    if (error instanceof DomainError) throw error;
    const message = error instanceof Error ? error.message : 'Soroban RPC simulation failed.';
    throw new DomainError(`Soroban invocation could not be prepared: ${message} No transaction was submitted.`, 409);
  }
}

/** Simulate, assemble and authorize a write without submitting it. */
export async function prepareSorobanInvocation(input: {
  config?: SorobanConfig; rpc?: SorobanRpc; operator?: Keypair; method: SorobanMethod;
  args: xdr.ScVal[]; write?: boolean; requiredAuth?: string;
}): Promise<PreparedSorobanInvocation> {
  const write = input.write ?? !input.method.startsWith('get_');
  const { assembled, config, expected } = await buildInvocation({ ...input, write });
  const unsignedXdr = assembled.toXdr();
  const transaction = decodeTransaction(unsignedXdr, config.passphrase);
  invocationParts(transaction, expected);
  return {
    contractId: config.contractId, method: input.method, source: expected.source, write,
    unsignedXdr, invocationHash: Buffer.from(transaction.hash()).toString('hex'), networkPassphrase: config.passphrase,
  };
}

/** Sign only the exact prepared envelope. Auth signatures were applied during
 * preparation; adding an envelope signature does not change the transaction hash. */
export function signSorobanInvocation(prepared: PreparedSorobanInvocation, operator: Keypair): string {
  let transaction: Transaction;
  try { transaction = decodeTransaction(prepared.unsignedXdr, prepared.networkPassphrase); }
  catch (error) { if (error instanceof DomainError) throw error; throw new DomainError('The prepared Soroban transaction could not be decoded.', 400); }
  if (Buffer.from(transaction.hash()).toString('hex') !== prepared.invocationHash) throw new DomainError('The prepared Soroban transaction hash changed.', 409);
  if (operator.publicKey() !== prepared.source) throw new DomainError('The Soroban signer does not match the prepared source account.', 409);
  transaction.sign(operator);
  if (transaction.signatures.length === 0 || Buffer.from(transaction.hash()).toString('hex') !== prepared.invocationHash) throw new DomainError('The signed Soroban transaction does not match the prepared hash.', 409);
  return transaction.toXdr();
}

export async function prepareSorobanPaymentReference(input: {
  payment: Payment; status: SorobanPaymentStatus; config?: SorobanConfig; rpc?: SorobanRpc; operator?: Keypair;
}): Promise<PreparedSorobanPaymentReference> {
  const payment = input.payment;
  if (payment.demo) throw new DomainError('Demo payment records cannot be attached to a Soroban contract.', 400);
  const reference = sorobanReferenceForPayment(payment);
  validateSorobanReference(reference);
  const paymentTxHash = optionalSorobanHash(payment.stellarTxHash ?? payment.soroban?.paymentTxHash, 'payment hash');
  if (input.status !== 'Pending' && !paymentTxHash) throw new DomainError('A Horizon payment hash is required before recording a non-pending Soroban reference.', 409);
  if (input.status === 'Pending' && paymentTxHash) throw new DomainError('A pending contract reference cannot retain a transaction hash.', 409);
  const config = requireConfig(true, input.config, Boolean(input.operator));
  const operator = input.operator ?? config.operator!;
  const prepared = await prepareSorobanInvocation({
    config, rpc: input.rpc, operator, method: 'record_payment_reference', write: true, requiredAuth: operator.publicKey(),
    args: [scAddress(operator.publicKey()), scString(reference), scString(paymentTxHash ?? ''), sorobanArgs.paymentStatus(input.status)],
  });
  const signedXdr = signSorobanInvocation(prepared, operator);
  return { ...prepared, reference, paymentTxHash, requestedStatus: input.status, signedXdr };
}

function hashOf(transaction: Transaction): string { return Buffer.from(transaction.hash()).toString('hex'); }

function decodeTransaction(encoded: string, passphrase: string): Transaction {
  const transaction = TransactionBuilder.fromXdr(encoded, passphrase);
  if (!('source' in transaction)) throw new DomainError('Fee-bump Soroban transactions are not supported.', 400);
  return transaction;
}

function isMissingRpcError(error: any): boolean {
  return error?.status === 404 || error?.statusCode === 404 || error?.response?.status === 404 || error?.code === 'NOT_FOUND';
}

async function canonicalTransaction(rpcServer: SorobanRpc, hash: string): Promise<{ kind: 'found'; response: any } | { kind: 'missing' } | { kind: 'unavailable'; error: unknown }> {
  try {
    const response: any = await rpcServer.getTransaction(hash);
    if (response?.status === 'NOT_FOUND') return { kind: 'missing' };
    if (response?.status !== 'SUCCESS' && response?.status !== 'FAILED') return { kind: 'unavailable', error: new Error('Soroban RPC returned an unknown transaction state.') };
    return { kind: 'found', response };
  } catch (error) {
    if (isMissingRpcError(error)) return { kind: 'missing' };
    return { kind: 'unavailable', error };
  }
}

function eventContractId(event: any): string {
  try {
    const bytes = event?.contractId?.toBytes?.() ?? event?.contractId?.value;
    return bytes ? StrKey.encodeContract(bytes) : '';
  } catch { return ''; }
}

function contractEvents(response: any): any[] {
  const groups = response?.events?.contractEventsXdr ?? response?.contractEventsXdr ?? [];
  const events: any[] = [];
  for (const group of Array.isArray(groups) ? groups : []) {
    if (Array.isArray(group)) {
      for (const event of group) {
        try { events.push(typeof event === 'string' ? xdr.ContractEvent.fromXdr(event, 'base64') : event); } catch { /* ignore malformed unrelated event */ }
      }
    } else {
      try { events.push(typeof group === 'string' ? xdr.ContractEvent.fromXdr(group, 'base64') : group); } catch { /* ignore malformed unrelated event */ }
    }
  }
  return events;
}

/** Parse only the contract's payment event shape; unrelated events are ignored. */
export function parseSorobanPaymentEvent(event: any, expected: { contractId: string; reference: string; invocationHash: string; ledger?: number }): SorobanPaymentEvent | undefined {
  const contractId = eventContractId(event);
  if (!contractId || contractId !== expected.contractId) return undefined;
  const body = event?.body?.value ?? event?.body?.v0 ?? event?.body;
  const topics = body?.topics ?? event?.topic ?? [];
  let nativeTopics: any[];
  let data: any;
  try {
    nativeTopics = topics.map((topic: any) => scValToNative(topic));
    data = scValToNative(body?.data ?? event?.value);
  } catch { return undefined; }
  if (nativeTopics[0] !== 'payment' || nativeTopics[1] !== expected.reference) return undefined;
  if (!Array.isArray(data) || data.length < 3) throw new DomainError('A Soroban payment event has an invalid data payload.', 502);
  const status = sorobanStatusFromContract(data[1]);
  const paymentTxHash = validSorobanHash(String(data[2]), 'payment hash in contract event');
  return {
    reference: expected.reference, contractId: expected.contractId, invocationHash: expected.invocationHash,
    operator: typeof data[0] === 'string' ? data[0] : undefined, status, paymentTxHash, ledger: expected.ledger,
  };
}

function eventsForInvocation(response: any, expected: { contractId: string; reference: string; invocationHash: string; ledger?: number }): SorobanPaymentEvent[] {
  const result: SorobanPaymentEvent[] = [];
  for (const event of contractEvents(response)) {
    const parsed = parseSorobanPaymentEvent(event, expected);
    if (parsed) result.push(parsed);
  }
  return result;
}

function outcomePending(hash: string, message: string, retryable = true): SorobanOperationOutcome {
  return { status: 'Verification pending', invocationHash: hash, message, retryable };
}

function outcomeFromCanonical(response: any, hash: string, expected?: { contractId: string; reference: string; paymentTxHash?: string }): SorobanOperationOutcome {
  const responseHash = String(response?.txHash ?? '').toLowerCase();
  if (responseHash && responseHash !== hash) throw new DomainError('Soroban RPC returned a different transaction hash.', 502);
  const ledger = Number(response?.ledger);
  const validLedger = Number.isSafeInteger(ledger) && ledger > 0 ? ledger : undefined;
  if (response?.status === 'FAILED') return { status: 'Failed', invocationHash: hash, ledger: validLedger, message: 'Soroban RPC confirms that the invocation failed on Testnet.', retryable: false };
  if (response?.status !== 'SUCCESS') return outcomePending(hash, 'Soroban RPC has not supplied a canonical invocation result yet.');
  if (!expected) return { status: 'Verification pending', invocationHash: hash, ledger: validLedger, message: 'The Soroban invocation is canonical, but its payment event has not been reconciled.', retryable: true };
  const events = eventsForInvocation(response, { contractId: expected.contractId, reference: expected.reference, invocationHash: hash, ledger: validLedger });
  for (const event of events) {
    if (expected.paymentTxHash && event.paymentTxHash !== expected.paymentTxHash) throw new DomainError('A Soroban payment event contains a different Horizon payment hash.', 502);
  }
  const event = events.at(-1);
  if (!event) return { status: 'Verification pending', invocationHash: hash, ledger: validLedger, message: 'The Soroban invocation succeeded, but no matching payment event is available yet.', retryable: true };
  return {
    status: event.status, contractStatus: event.status, event, invocationHash: hash, ledger: validLedger,
    message: `Soroban contract event reconciled as ${event.status}; Horizon payment verification remains separate.`, retryable: event.status !== 'Verified' && event.status !== 'Failed',
  };
}

/** Submit an exact signed envelope, or reconcile it if it is already canonical. */
export async function submitSorobanSignedInvocation(input: {
  signedXdr: string; invocationHash: string; contractId: string; method: SorobanMethod; source: string;
  networkPassphrase?: string; rpc?: SorobanRpc; config?: SorobanConfig;
  reference?: string; paymentTxHash?: string;
}): Promise<SorobanOperationOutcome> {
  const config = input.config ? requireConfig(false, input.config) : requireConfig(false);
  const rpcServer = input.rpc ?? defaultRpc(config);
  const passphrase = input.networkPassphrase ?? config.passphrase;
  let transaction: Transaction;
  try { transaction = decodeTransaction(input.signedXdr, passphrase); }
  catch (error) { if (error instanceof DomainError) throw error; throw new DomainError('The signed Soroban transaction could not be decoded.', 400); }
  const hash = validSorobanHash(input.invocationHash, 'invocation hash').toLowerCase();
  if (hashOf(transaction) !== hash) throw new DomainError('Signed Soroban transaction does not match the backend-recorded invocation hash.', 409);
  if (transaction.signatures.length === 0) throw new DomainError('The Soroban transaction has no envelope signature.', 400);
  invocationParts(transaction, { contractId: input.contractId, method: input.method, source: input.source });
  const expected = input.reference ? { contractId: input.contractId, reference: input.reference, paymentTxHash: input.paymentTxHash } : undefined;
  const before = await canonicalTransaction(rpcServer, hash);
  if (before.kind === 'found') return outcomeFromCanonical(before.response, hash, expected);
  if (before.kind === 'unavailable') return outcomePending(hash, `Soroban RPC could not establish whether this invocation exists: ${before.error instanceof Error ? before.error.message : 'network error'}. Retry the same signed envelope later.`);
  let sent: any;
  try { sent = await rpcServer.sendTransaction(transaction); }
  catch (error) {
    const after = await canonicalTransaction(rpcServer, hash);
    if (after.kind === 'found') return outcomeFromCanonical(after.response, hash, expected);
    if (after.kind === 'unavailable') return outcomePending(hash, `Soroban submission outcome is unknown: ${after.error instanceof Error ? after.error.message : 'network error'}. Retry the same signed envelope.`);
    return outcomePending(hash, `Soroban submission was not confirmed: ${error instanceof Error ? error.message : 'RPC error'}. Retry the same signed envelope; no verified payment was recorded.`);
  }
  if (sent?.hash && String(sent.hash).toLowerCase() !== hash) throw new DomainError('Soroban RPC returned a different invocation hash.', 502);
  if (sent?.status === 'ERROR') {
    const after = await canonicalTransaction(rpcServer, hash);
    if (after.kind === 'found') return outcomeFromCanonical(after.response, hash, expected);
    return outcomePending(hash, `Soroban RPC rejected the invocation: ${sent.errorResult ? 'transaction error' : 'submission error'}. Reconcile before retrying the same envelope.`);
  }
  if (!['PENDING', 'DUPLICATE', 'TRY_AGAIN_LATER'].includes(sent?.status)) return outcomePending(hash, 'Soroban RPC returned an unknown submission state.');
  const after = await canonicalTransaction(rpcServer, hash);
  if (after.kind === 'found') return outcomeFromCanonical(after.response, hash, expected);
  if (after.kind === 'unavailable') return outcomePending(hash, 'The invocation was accepted for processing, but Soroban RPC is unavailable for confirmation.');
  return outcomePending(hash, sent?.status === 'DUPLICATE' ? 'The invocation is already known to RPC but is not canonical yet. Retry reconciliation with the same hash.' : 'The invocation is pending or not yet visible to Soroban RPC. Retry the same signed envelope.');
}

async function simulateRead(config: SorobanConfig & { contractId: string; rpcUrl: string }, rpcServer: SorobanRpc, method: 'get_payment' | 'get_request', reference: string): Promise<any> {
  try {
    const assembled = await AssembledTransaction.build({
      contractId: config.contractId, method, args: [scString(reference)], networkPassphrase: config.passphrase,
      rpcUrl: config.rpcUrl, server: rpcServer as any, simulate: true, parseResultXdr: scValToNative,
    });
    return assembled.result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/PaymentNotFound|RequestNotFound|Error\(Contract, [45]\)|not found/i.test(message)) return undefined;
    throw new DomainError(`Soroban contract read failed: ${message}`, 502);
  }
}

export async function readSorobanPayment(referenceInput: string, input: { config?: SorobanConfig; rpc?: SorobanRpc } = {}): Promise<SorobanContractPayment | undefined> {
  const reference = validateSorobanReference(referenceInput);
  const config = requireConfig(false, input.config);
  const value = await simulateRead(config, input.rpc ?? defaultRpc(config), 'get_payment', reference);
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || value.reference !== reference) throw new DomainError('Soroban returned a payment record for a different reference.', 502);
  const paymentTxHash = value.tx_hash ? validSorobanHash(String(value.tx_hash), 'payment hash in contract record') : undefined;
  return { reference, paymentTxHash, status: sorobanStatusFromContract(value.status) };
}

export async function readSorobanRequest(referenceInput: string, input: { config?: SorobanConfig; rpc?: SorobanRpc } = {}): Promise<unknown> {
  const reference = validateSorobanReference(referenceInput);
  const config = requireConfig(false, input.config);
  return simulateRead(config, input.rpc ?? defaultRpc(config), 'get_request', reference);
}

/** Read the contract record and, when present, reconcile its latest invocation
 * and payment event. This function never calls Horizon. */
export async function reconcileSorobanPayment(payment: Payment, input: { config?: SorobanConfig; rpc?: SorobanRpc } = {}): Promise<SorobanReconciliationOutcome> {
  const config = requireConfig(false, input.config);
  const rpcServer = input.rpc ?? defaultRpc(config);
  const reference = sorobanReferenceForPayment(payment);
  const paymentTxHash = optionalSorobanHash(payment.stellarTxHash ?? payment.soroban?.paymentTxHash, 'payment hash');
  const current = payment.soroban;
  const invocationHash = optionalSorobanHash(current?.invocationHash, 'invocation hash');
  const contract = await readSorobanPayment(reference, { config, rpc: rpcServer });
  let invocation: any;
  let initialCanonical: Awaited<ReturnType<typeof canonicalTransaction>> | undefined;
  if (invocationHash) {
    initialCanonical = await canonicalTransaction(rpcServer, invocationHash);
    if (initialCanonical.kind === 'found') invocation = initialCanonical.response;
  }
  if (!contract) {
    if (invocationHash && invocation?.status === 'FAILED') return { status: 'Failed', reference, contractId: config.contractId, paymentTxHash, invocationHash, invocationStatus: 'Failed', message: 'The Soroban invocation failed and no contract payment record exists.' };
    return { status: 'Verification pending', reference, contractId: config.contractId, paymentTxHash, invocationHash, invocationStatus: invocationHash ? 'Verification pending' : undefined, message: 'The contract has no readable payment record for this reference yet. This is not a verified payment.' };
  }
  if (contract.reference !== reference || (paymentTxHash && contract.paymentTxHash && contract.paymentTxHash !== paymentTxHash) || (current?.paymentTxHash && contract.paymentTxHash && current.paymentTxHash !== contract.paymentTxHash)) {
    throw new DomainError('The contract payment record does not match the backend reference or Horizon payment hash.', 502);
  }
  let event: SorobanPaymentEvent | undefined;
  let invocationStatus: SorobanPaymentStatus | undefined;
  if (invocationHash) {
    const canonical = initialCanonical ?? await canonicalTransaction(rpcServer, invocationHash);
    if (canonical.kind === 'found') {
      invocationStatus = canonical.response.status === 'FAILED' ? 'Failed' : 'Submitted';
      const ledger = Number(canonical.response.ledger);
      const events = eventsForInvocation(canonical.response, { contractId: config.contractId, reference, invocationHash, ledger: Number.isSafeInteger(ledger) ? ledger : undefined });
      for (const candidate of events) {
        if (paymentTxHash && candidate.paymentTxHash !== paymentTxHash) throw new DomainError('The Soroban event and backend Horizon hash do not match.', 502);
      }
      event = events.at(-1);
      if (event && event.status !== contract.status) throw new DomainError('The latest Soroban event conflicts with the contract payment record. Manual review is required.', 502);
    } else invocationStatus = 'Verification pending';
  }
  return {
    status: contract.status, reference, contractId: config.contractId,
    paymentTxHash: contract.paymentTxHash ?? paymentTxHash, invocationHash, invocationStatus,
    ledger: invocation?.ledger ?? current?.ledger, event,
    message: invocationStatus === 'Failed' && contract.status !== 'Failed'
      ? `The latest Soroban invocation failed, while the existing contract record remains ${contract.status}. Manual review is required.`
      : `Contract record reconciled as ${contract.status}; Horizon verification is still required for a verified payment.`,
  };
}

/** Convenience operation for callers that want prepare/sign/submit in one step.
 * Routes normally persist the prepared signed envelope before submission. */
export async function recordSorobanPaymentReference(input: {
  payment: Payment; status: SorobanPaymentStatus; config?: SorobanConfig; rpc?: SorobanRpc; operator?: Keypair;
  onPrepared?: (prepared: PreparedSorobanPaymentReference) => Promise<void>;
}): Promise<SorobanOperationOutcome> {
  const prepared = await prepareSorobanPaymentReference(input);
  await input.onPrepared?.(prepared);
  return submitSorobanSignedInvocation({
    signedXdr: prepared.signedXdr, invocationHash: prepared.invocationHash, contractId: prepared.contractId,
    method: prepared.method, source: prepared.source, networkPassphrase: prepared.networkPassphrase,
    rpc: input.rpc, config: input.config, reference: prepared.reference, paymentTxHash: prepared.paymentTxHash,
  });
}
