import { describe, expect, it, vi } from 'vitest';
import {
  Account, Asset, Horizon, Keypair, Memo, Networks, Operation, TransactionBuilder,
  type Transaction,
} from '@stellar/stellar-sdk';
import {
  decodeAndValidateStellarPayment, memoText, normalizeStellarAmount, prepareStellarPayment,
  reconcileStellarPayment, stellarTransactionHash, submitAndVerifyStellarPayment,
  assertTestnetDemoEnabled, testnetDemoDestination, TESTNET_DEMO_RECEIVER, isStellarTestnetConfig,
} from './stellar';
import { DomainError } from './errors';
import type { Payment } from '../types';

describe('shared Testnet demonstration destination', () => {
  it('accepts case-insensitive Testnet labels and surrounding whitespace but rejects Mainnet', () => {
    expect(isStellarTestnetConfig('Testnet', 'Test SDF Network ; September 2015')).toBe(true);
    expect(isStellarTestnetConfig(' testNET ', ' Test SDF Network ; September 2015 ')).toBe(true);
    expect(isStellarTestnetConfig('mainnet', 'Public Global Stellar Network ; September 2015')).toBe(false);
    expect(isStellarTestnetConfig('Testnet', 'Public Global Stellar Network ; September 2015')).toBe(false);
  });

  it('uses the shared configured public wallet and rejects Mainnet mode', () => {
    expect(testnetDemoDestination()).toBe(TESTNET_DEMO_RECEIVER);
    expect(TESTNET_DEMO_RECEIVER).toBe('GD2TT34PIOZN25CHPVA2JNU5UKHDTS2SA6T4K6KXJTLPCGBRX347JZB2');
    expect(() => assertTestnetDemoEnabled(false)).toThrow('only on Stellar Testnet');
  });

  it('accepts a valid deployment-configured Testnet recipient and rejects malformed addresses', () => {
    const original = process.env.STELLAR_TESTNET_DEMO_RECEIVER;
    const recipient = Keypair.random().publicKey();
    try {
      process.env.STELLAR_TESTNET_DEMO_RECEIVER = recipient;
      expect(testnetDemoDestination()).toBe(recipient);
      process.env.STELLAR_TESTNET_DEMO_RECEIVER = 'not-a-Stellar-address';
      expect(() => testnetDemoDestination()).toThrow('valid Stellar public key');
    } finally {
      if (original === undefined) delete process.env.STELLAR_TESTNET_DEMO_RECEIVER;
      else process.env.STELLAR_TESTNET_DEMO_RECEIVER = original;
    }
  });
});

const source = Keypair.random();
const destination = Keypair.random().publicKey();
const payment: Payment = {
  id: 'pay-test', requestId: 'request-test', planId: 'plan-test', planName: 'Test plan',
  consumerId: 'consumer-test', providerId: 'provider-test',
  amountNGN: 10000, asset: 'XLM', amountAsset: '1', status: 'Pending', network: 'testnet', demo: false,
  stellarSource: source.publicKey(), stellarDestination: destination, stellarMemo: 'PC-test-reference', createdAt: new Date().toISOString(),
};

function buildTransaction({ memo = payment.stellarMemo!, amount = '1', to = destination, from = source.publicKey(), asset = Asset.native(), sign = false, fee = '100' } = {}) {
  const transaction = new TransactionBuilder(new Account(from, '1'), { fee, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: to, asset, amount }))
    .addMemo(Memo.text(memo))
    .setTimeout(300)
    .build();
  if (sign) transaction.sign(source);
  return transaction;
}

function transactionXdr(memo = payment.stellarMemo!, amount = '1') {
  return buildTransaction({ memo, amount }).toXDR();
}

function paymentFor(transaction: Transaction): Payment {
  return { ...payment, stellarPreparedHash: stellarTransactionHash(transaction) };
}

function canonicalRecord(transaction: Transaction, overrides: Record<string, unknown> = {}) {
  return {
    hash: stellarTransactionHash(transaction), successful: true, source_account: source.publicKey(),
    memo: memoText(transaction.memo.value), ledger: 123, ...overrides,
  };
}

function canonicalOperation(transaction: Transaction, overrides: Record<string, unknown> = {}) {
  const operation = transaction.operations[0];
  if (operation.type !== 'payment') throw new Error('test transaction must be a payment');
  return {
    type: 'payment', from: source.publicKey(), to: operation.destination,
    amount: operation.amount, asset_type: 'native', ...overrides,
  };
}

function horizonMock(transaction: Transaction, options: {
  record?: Record<string, unknown>; operation?: Record<string, unknown>;
  missingFirst?: boolean; alwaysMissing?: boolean; submitError?: Error; offline?: boolean;
} = {}) {
  const hash = stellarTransactionHash(transaction);
  const record = options.record ?? canonicalRecord(transaction);
  const operation = options.operation ?? canonicalOperation(transaction);
  let transactionCalls = 0;
  const submit = vi.fn(async () => {
    if (options.submitError) throw options.submitError;
    return { hash, ledger: 123, successful: true };
  });
  const horizon = {
    transactions: () => ({ transaction: (requested: string) => ({ call: async () => {
      transactionCalls += 1;
      if (options.offline) throw new Error('Horizon offline');
      if (requested !== hash || options.alwaysMissing || (options.missingFirst && transactionCalls === 1)) throw { response: { status: 404 } };
      return record;
    } }) }),
    operations: () => ({ forTransaction: () => ({ limit: () => ({ call: async () => ({ records: [operation] }) }) }) }),
    submitTransaction: submit,
  } as unknown as Horizon.Server;
  return { horizon, submit };
}

describe('Stellar payment validation', () => {
  it('decodes text memos returned as UTF-8 bytes', () => {
    expect(memoText(new TextEncoder().encode('PC-test-reference'))).toBe('PC-test-reference');
    expect(memoText('PC-test-reference')).toBe('PC-test-reference');
  });

  it('normalizes exact seven-decimal amounts without floating point rounding', () => {
    expect(normalizeStellarAmount('1')).toBe('1.0000000');
    expect(normalizeStellarAmount('0001.2300000')).toBe('1.2300000');
    expect(() => normalizeStellarAmount('0.00000001')).toThrow(DomainError);
  });

  it('accepts a transaction matching source, destination, native asset, amount and memo', () => {
    const transaction = decodeAndValidateStellarPayment(payment, transactionXdr());
    expect(transaction.operations[0].type).toBe('payment');
  });

  it('rejects a transaction whose memo does not match the payment reference', () => {
    expect(() => decodeAndValidateStellarPayment(payment, transactionXdr('PC-other-reference'))).toThrow(DomainError);
  });

  it('rejects a transaction whose amount or destination was changed', () => {
    expect(() => decodeAndValidateStellarPayment(payment, transactionXdr(payment.stellarMemo, '2'))).toThrow(DomainError);
    expect(() => decodeAndValidateStellarPayment(payment, buildTransaction({ to: Keypair.random().publicKey() }).toXDR())).toThrow(DomainError);
  });

  it('rejects a non-native asset and an incorrect transaction source', () => {
    const usdc = new Asset('USDC', Keypair.random().publicKey());
    expect(() => decodeAndValidateStellarPayment(payment, buildTransaction({ asset: usdc }).toXDR())).toThrow(DomainError);
    expect(() => decodeAndValidateStellarPayment(payment, buildTransaction({ from: Keypair.random().publicKey() }).toXDR())).toThrow(DomainError);
  });

  it('requires the signed envelope to match the backend prepared hash', () => {
    const prepared = buildTransaction({ sign: true });
    const changed = buildTransaction({ sign: true, fee: '200' });
    expect(() => decodeAndValidateStellarPayment(paymentFor(prepared), changed.toXDR())).not.toThrow();
    return expect(submitAndVerifyStellarPayment(paymentFor(prepared), changed.toXDR(), horizonMock(prepared).horizon)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('canonical Horizon verification', () => {
  it('verifies a successful submission and its canonical payment operation', async () => {
    const transaction = buildTransaction({ sign: true });
    const { horizon, submit } = horizonMock(transaction, { missingFirst: true });
    const result = await submitAndVerifyStellarPayment(paymentFor(transaction), transaction.toXDR(), horizon);
    expect(result.status).toBe('Verified');
    expect(result.ledger).toBe(123);
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('does not resubmit an already canonical transaction', async () => {
    const transaction = buildTransaction({ sign: true });
    const { horizon, submit } = horizonMock(transaction);
    const result = await submitAndVerifyStellarPayment(paymentFor(transaction), transaction.toXDR(), horizon);
    expect(result.status).toBe('Verified');
    expect(submit).not.toHaveBeenCalled();
  });

  it.each([
    ['destination', { to: Keypair.random().publicKey() }],
    ['asset', { asset_type: 'credit_alphanum4', asset_code: 'USDC' }],
    ['amount', { amount: '2.0000000' }],
  ])('rejects a canonical payment with a different %s', async (_label, override) => {
    const transaction = buildTransaction({ sign: true });
    const { horizon } = horizonMock(transaction, { operation: canonicalOperation(transaction, override) });
    await expect(submitAndVerifyStellarPayment(paymentFor(transaction), transaction.toXDR(), horizon)).rejects.toBeInstanceOf(DomainError);
  });

  it('rejects canonical source or memo mismatches', async () => {
    const transaction = buildTransaction({ sign: true });
    for (const override of [{ source_account: Keypair.random().publicKey() }, { memo: 'PC-other-reference' }]) {
      const { horizon } = horizonMock(transaction, { record: canonicalRecord(transaction, override) });
      await expect(submitAndVerifyStellarPayment(paymentFor(transaction), transaction.toXDR(), horizon)).rejects.toBeInstanceOf(DomainError);
    }
  });

  it('marks a canonical failed transaction as Failed, not Verified', async () => {
    const transaction = buildTransaction({ sign: true });
    const { horizon } = horizonMock(transaction, { record: canonicalRecord(transaction, { successful: false }) });
    const result = await submitAndVerifyStellarPayment(paymentFor(transaction), transaction.toXDR(), horizon);
    expect(result.status).toBe('Failed');
  });

  it('keeps an uncertain submission pending instead of marking it failed', async () => {
    const transaction = buildTransaction({ sign: true });
    const { horizon } = horizonMock(transaction, { alwaysMissing: true, submitError: new Error('timeout') });
    const result = await submitAndVerifyStellarPayment(paymentFor(transaction), transaction.toXDR(), horizon);
    expect(result.status).toBe('Verification pending');
  });

  it('does not submit when Horizon cannot establish whether the hash exists', async () => {
    const transaction = buildTransaction({ sign: true });
    const { horizon, submit } = horizonMock(transaction, { offline: true });
    const result = await submitAndVerifyStellarPayment(paymentFor(transaction), transaction.toXDR(), horizon);
    expect(result.status).toBe('Verification pending');
    expect(submit).not.toHaveBeenCalled();
  });

  it('reconciles a canonical text memo exposed as Base64 by Horizon or an explorer adapter', async () => {
    const transaction = buildTransaction({ sign: true });
    const encodedMemo = Buffer.from(payment.stellarMemo!, 'utf8').toString('base64');
    const { horizon } = horizonMock(transaction, {
      record: canonicalRecord(transaction, { memo: encodedMemo, memo_bytes: encodedMemo }),
    });
    const result = await reconcileStellarPayment({ ...paymentFor(transaction), stellarTxHash: stellarTransactionHash(transaction) }, horizon);
    expect(result.status).toBe('Verified');
  });

  it('reconciles only the backend stored hash', async () => {
    const transaction = buildTransaction({ sign: true });
    const { horizon } = horizonMock(transaction);
    const result = await reconcileStellarPayment({ ...paymentFor(transaction), stellarTxHash: stellarTransactionHash(transaction) }, horizon);
    expect(result.status).toBe('Verified');
  });
});

describe('direct consumer payments', () => {
  const directPayment: Payment = {
    ...payment, requestId: undefined, planId: 'plan-direct', planName: 'Direct plan', paymentType: 'direct', amountNGN: 1500,
    stellarMemo: 'PC-direct-test', stellarQuoteId: 'quote-direct-test',
    stellarQuoteCreatedAt: '2026-01-01T00:00:00.000Z', stellarQuoteExpiresAt: '2099-01-01T00:00:00.000Z',
    stellarNgNPerXlm: '1500.00', stellarQuotedXlm: '1',
  };

  function directTransaction(sign = false) {
    const transaction = new TransactionBuilder(new Account(source.publicKey(), '1'), { fee: '100', networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.payment({ destination, asset: Asset.native(), amount: '1' }))
      .addMemo(Memo.text(directPayment.stellarMemo!))
      .setTimeout(300)
      .build();
    if (sign) transaction.sign(source);
    return transaction;
  }

  it('rejects malformed direct records with fabricated request or naira data', () => {
    expect(() => decodeAndValidateStellarPayment({ ...directPayment, requestId: 'fabricated-request' }, directTransaction().toXDR())).toThrow('A direct payment cannot contain');
    expect(() => decodeAndValidateStellarPayment({ ...directPayment, amountNGN: 5000 }, directTransaction().toXDR())).toThrow('NGN amount');
  });

  it('prepares a real Testnet XDR with the consumer source and provider destination', async () => {
    const horizon = {
      loadAccount: vi.fn().mockResolvedValue(new Account(source.publicKey(), '1')),
      fetchBaseFee: vi.fn().mockResolvedValue('100'),
    } as unknown as Horizon.Server;

    const prepared = await prepareStellarPayment(directPayment, horizon);
    const decoded = TransactionBuilder.fromXDR(prepared.unsignedXdr, Networks.TESTNET);

    expect(prepared.source).toBe(source.publicKey());
    expect(prepared.destination).toBe(destination);
    expect(prepared.amount).toBe('1');
    expect(decoded.source).toBe(source.publicKey());
    expect(decoded.operations[0]).toMatchObject({ type: 'payment', destination, amount: '1.0000000' });
    expect(prepared.networkPassphrase).toBe(Networks.TESTNET);
  });

  it('verifies a direct payment only from canonical Horizon evidence', async () => {
    const transaction = directTransaction(true);
    const { horizon } = horizonMock(transaction);
    const result = await submitAndVerifyStellarPayment({
      ...directPayment, stellarPreparedHash: stellarTransactionHash(transaction),
    }, transaction.toXDR(), horizon);

    expect(result.status).toBe('Verified');
    expect(result.txHash).toBe(stellarTransactionHash(transaction));
  });

  it.each([
    ['pending', { alwaysMissing: true, submitError: new Error('timeout') }, 'Verification pending'],
    ['failed', { record: { successful: false } }, 'Failed'],
  ] as const)('keeps a direct %s outcome distinct', async (_label, options, expected) => {
    const transaction = directTransaction(true);
    const overrides = options.record ? { record: canonicalRecord(transaction, options.record) } : options;
    const { horizon } = horizonMock(transaction, overrides);
    const result = await submitAndVerifyStellarPayment({
      ...directPayment, stellarPreparedHash: stellarTransactionHash(transaction),
    }, transaction.toXDR(), horizon);

    expect(result.status).toBe(expected);
  });
});
