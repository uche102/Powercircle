import { describe, expect, it, vi } from 'vitest';
import {
  Account, Asset, Horizon, Keypair, Memo, Networks, Operation, TransactionBuilder,
  type Transaction,
} from '@stellar/stellar-sdk';
import {
  decodeAndValidateStellarPayment, memoText, normalizeStellarAmount,
  reconcileStellarPayment, stellarTransactionHash, submitAndVerifyStellarPayment,
} from './stellar';
import { DomainError } from './errors';
import type { Payment } from '../types';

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

  it('reconciles only the backend stored hash', async () => {
    const transaction = buildTransaction({ sign: true });
    const { horizon } = horizonMock(transaction);
    const result = await reconcileStellarPayment({ ...paymentFor(transaction), stellarTxHash: stellarTransactionHash(transaction) }, horizon);
    expect(result.status).toBe('Verified');
  });
});
