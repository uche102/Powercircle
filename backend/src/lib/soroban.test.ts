import { describe, expect, it, vi } from 'vitest';
import {
  Account, Address, Contract, Keypair, Networks, SorobanDataBuilder, StrKey,
  TransactionBuilder, xdr,
} from '@stellar/stellar-sdk';
import type { Payment, SorobanPaymentStatus } from '../types.js';
import { DomainError } from './errors.js';
import {
  prepareSorobanPaymentReference, readSorobanPayment, reconcileSorobanPayment,
  recordSorobanPaymentReference, signSorobanInvocation, submitSorobanSignedInvocation,
  type SorobanConfig, type SorobanRpc,
} from './soroban.js';

// Test-only addresses and hashes. They are not deployment or Testnet evidence.
const contractId = StrKey.encodeContract(new Uint8Array(32).fill(7));
const operator = Keypair.random();
const other = Keypair.random();
const paymentHash = 'a'.repeat(64);
const invocationHash = 'b'.repeat(64);
const config: SorobanConfig = {
  network: 'testnet', passphrase: Networks.TESTNET, rpcUrl: 'https://rpc.test',
  contractId, timeoutMs: 1000,
};

function payment(overrides: Partial<Payment> = {}): Payment {
  return {
    id: 'pay-test', requestId: 'request-test', planId: 'plan-test', planName: 'Test plan',
    consumerId: 'consumer-test', providerId: 'provider-test', amountNGN: 5000,
    asset: 'XLM', amountAsset: '0.001', status: 'Submitted', network: 'testnet', demo: false,
    stellarSource: operator.publicKey(), stellarDestination: other.publicKey(), stellarMemo: 'PC-pay-test',
    stellarTxHash: paymentHash, createdAt: new Date().toISOString(), ...overrides,
  };
}

function invokeArgs(method: string, args: xdr.ScVal[]) {
  return new xdr.InvokeContractArgs({
    contractAddress: new Contract(contractId).address().toScAddress(), functionName: method, args,
  });
}

function unsignedAuth(method: string, args: xdr.ScVal[], signer = operator) {
  const rootInvocation = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(invokeArgs(method, args)),
    subInvocations: [],
  });
  const credentials = new xdr.SorobanAddressCredentials({
    address: new Address(signer.publicKey()).toScAddress(), nonce: 1n,
    signatureExpirationLedger: 0, signature: xdr.ScVal.scvVec([]),
  });
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(credentials), rootInvocation,
  });
}

function simulation(auth: xdr.SorobanAuthorizationEntry[] = [], retval = xdr.ScVal.scvVoid()) {
  return {
    transactionData: new SorobanDataBuilder(), minResourceFee: '0', events: [], _parsed: true,
    result: { auth, retval },
  };
}

function referenceArgs(status: SorobanPaymentStatus = 'Submitted') {
  const statusName = status === 'Verification pending' ? 'VerificationPending' : status;
  return [
    new Address(operator.publicKey()).toScVal(), xdr.ScVal.scvString('PC-pay-test'),
    xdr.ScVal.scvString(paymentHash), xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(statusName)]),
  ];
}

function rpcMock(options: {
  auth?: xdr.SorobanAuthorizationEntry[]; simulation?: unknown; canonical?: unknown;
  send?: unknown; account?: Account;
} = {}) {
  const rpc: SorobanRpc = {
    getAccount: vi.fn(async () => options.account ?? new Account(operator.publicKey(), '1')),
    simulateTransaction: vi.fn(async () => options.simulation ?? simulation(options.auth ?? [unsignedAuth('record_payment_reference', referenceArgs())])),
    getLatestLedger: vi.fn(async () => ({ sequence: 100 })),
    sendTransaction: vi.fn(async (transaction: any) => options.send ?? { status: 'PENDING', hash: Buffer.from(transaction.hash()).toString('hex') }),
    getTransaction: vi.fn(async () => options.canonical ?? { status: 'NOT_FOUND' }),
  };
  return rpc;
}

function paymentEvent(status = 'Submitted', hash = paymentHash) {
  const statusName = status === 'Verification pending' ? 'VerificationPending' : status;
  const data = xdr.ScVal.scvVec([
    new Address(operator.publicKey()).toScVal(), xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(statusName)]), xdr.ScVal.scvString(hash),
  ]);
  return new xdr.ContractEvent({
    ext: xdr.ExtensionPoint.v0(), contractId: new xdr.ContractId(StrKey.decodeContract(contractId)),
    type: xdr.ContractEventType.contract,
    body: xdr.ContractEventBody.v0(new xdr.ContractEventV0({
      topics: [xdr.ScVal.scvSymbol('payment'), xdr.ScVal.scvString('PC-pay-test')], data,
    })),
  });
}

function successfulInvocation(status = 'Submitted', hash = paymentHash) {
  return {
    status: 'SUCCESS', txHash: invocationHash, ledger: 123,
    events: { contractEventsXdr: [[paymentEvent(status, hash)]] },
  };
}

describe('Soroban invocation and authorization (mocked RPC)', () => {
  it('prepares the exact contract invocation and signs its simulated authorization', async () => {
    const rpc = rpcMock();
    const prepared = await prepareSorobanPaymentReference({ payment: payment(), status: 'Submitted', config, rpc, operator });
    expect(prepared.reference).toBe('PC-pay-test');
    expect(prepared.paymentTxHash).toBe(paymentHash);
    expect(prepared.invocationHash).toMatch(/^[a-f0-9]{64}$/);
    expect(rpc.sendTransaction).not.toHaveBeenCalled();
    const transaction = TransactionBuilder.fromXdr(prepared.unsignedXdr, Networks.TESTNET);
    expect('source' in transaction && transaction.source).toBe(operator.publicKey());
    const operation = 'operations' in transaction ? transaction.operations[0] as any : undefined;
    expect(operation.type).toBe('invokeHostFunction');
    expect(operation.func.invokeContract.functionName.toString()).toBe('record_payment_reference');
    expect(operation.auth).toHaveLength(1);
    const signed = signSorobanInvocation(prepared, operator);
    const signedTransaction = TransactionBuilder.fromXdr(signed, Networks.TESTNET);
    expect('signatures' in signedTransaction && signedTransaction.signatures).toHaveLength(1);
  });

  it('rejects missing or incorrect authorization without submitting', async () => {
    const missing = rpcMock({ simulation: simulation([]) });
    await expect(prepareSorobanPaymentReference({ payment: payment(), status: 'Submitted', config, rpc: missing, operator }))
      .rejects.toBeInstanceOf(DomainError);
    expect(missing.sendTransaction).not.toHaveBeenCalled();

    const wrong = rpcMock({ auth: [unsignedAuth('record_payment_reference', referenceArgs(), other)] });
    await expect(prepareSorobanPaymentReference({ payment: payment(), status: 'Submitted', config, rpc: wrong, operator }))
      .rejects.toBeInstanceOf(DomainError);
    expect(wrong.sendTransaction).not.toHaveBeenCalled();
  });

  it('records a reference and retries the same signed envelope without a duplicate submission', async () => {
    let canonical: unknown = { status: 'NOT_FOUND' };
    const rpc = rpcMock({ canonical: undefined });
    rpc.getTransaction = vi.fn(async () => canonical);
    let preparedEnvelope: Awaited<ReturnType<typeof prepareSorobanPaymentReference>> | undefined;
    const first = await recordSorobanPaymentReference({
      payment: payment(), status: 'Submitted', config, rpc, operator,
      onPrepared: async (prepared) => { preparedEnvelope = prepared; },
    });
    expect(first.status).toBe('Verification pending');
    expect(rpc.sendTransaction).toHaveBeenCalledTimes(1);
    expect(preparedEnvelope?.signedXdr).toBeTruthy();

    canonical = { ...successfulInvocation('Submitted'), txHash: preparedEnvelope!.invocationHash };
    const retry = await submitSorobanSignedInvocation({
      signedXdr: preparedEnvelope!.signedXdr, invocationHash: preparedEnvelope!.invocationHash,
      contractId, method: 'record_payment_reference', source: operator.publicKey(), config, rpc,
      reference: 'PC-pay-test', paymentTxHash: paymentHash,
    });
    expect(retry.status).toBe('Submitted');
    expect(retry.event?.paymentTxHash).toBe(paymentHash);
    expect(rpc.sendTransaction).toHaveBeenCalledTimes(1);
  });

  it('keeps an uncertain submission pending and marks a canonical failure failed', async () => {
    const pendingRpc = rpcMock({ canonical: { status: 'NOT_FOUND' } });
    const prepared = await prepareSorobanPaymentReference({ payment: payment(), status: 'Submitted', config, rpc: pendingRpc, operator });
    const pending = await submitSorobanSignedInvocation({
      signedXdr: prepared.signedXdr, invocationHash: prepared.invocationHash, contractId,
      method: prepared.method, source: prepared.source, config, rpc: pendingRpc,
      reference: prepared.reference, paymentTxHash: paymentHash,
    });
    expect(pending.status).toBe('Verification pending');
    expect(pending.retryable).toBe(true);

    const failedRpc = rpcMock({ canonical: { status: 'FAILED', txHash: prepared.invocationHash, ledger: 124 } });
    const failed = await submitSorobanSignedInvocation({
      signedXdr: prepared.signedXdr, invocationHash: prepared.invocationHash, contractId,
      method: prepared.method, source: prepared.source, config, rpc: failedRpc,
      reference: prepared.reference, paymentTxHash: paymentHash,
    });
    expect(failed.status).toBe('Failed');
    expect(failed.retryable).toBe(false);
    expect(failedRpc.sendTransaction).not.toHaveBeenCalled();
  });
});

describe('Soroban contract record and event reconciliation', () => {
  it('reads a contract payment record without treating it as Horizon verification', async () => {
    const record = xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('reference'), val: xdr.ScVal.scvString('PC-pay-test') }),
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('tx_hash'), val: xdr.ScVal.scvString(paymentHash) }),
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('status'), val: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Verified')]) }),
    ]);
    const rpc = rpcMock({ simulation: simulation([], record) });
    await expect(readSorobanPayment('PC-pay-test', { config, rpc })).resolves.toEqual({
      reference: 'PC-pay-test', paymentTxHash: paymentHash, status: 'Verified',
    });
  });

  it('reconciles a contract event with the stored reference and Horizon hash', async () => {
    const record = xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('reference'), val: xdr.ScVal.scvString('PC-pay-test') }),
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('tx_hash'), val: xdr.ScVal.scvString(paymentHash) }),
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('status'), val: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Submitted')]) }),
    ]);
    const rpc = rpcMock({ simulation: simulation([], record), canonical: successfulInvocation('Submitted') });
    const result = await reconcileSorobanPayment(payment({
      soroban: {
        reference: 'PC-pay-test', contractId, paymentTxHash: paymentHash, invocationHash,
        status: 'Submitted', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      },
    }), { config, rpc });
    expect(result.status).toBe('Submitted');
    expect(result.event?.invocationHash).toBe(invocationHash);
    expect(result.event?.paymentTxHash).toBe(paymentHash);
  });

  it('rejects an event that binds a different Horizon payment hash', async () => {
    const record = xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('reference'), val: xdr.ScVal.scvString('PC-pay-test') }),
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('tx_hash'), val: xdr.ScVal.scvString(paymentHash) }),
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('status'), val: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Submitted')]) }),
    ]);
    const rpc = rpcMock({ simulation: simulation([], record), canonical: successfulInvocation('Submitted', 'c'.repeat(64)) });
    await expect(reconcileSorobanPayment(payment({
      soroban: {
        reference: 'PC-pay-test', contractId, paymentTxHash: paymentHash, invocationHash,
        status: 'Submitted', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      },
    }), { config, rpc })).rejects.toBeInstanceOf(DomainError);
  });
});
