import { describe, expect, it } from 'vitest';
import {
  Account, Asset, Keypair, Memo, Networks, Operation, TransactionBuilder,
} from '@stellar/stellar-sdk';
import { decodeAndValidateStellarPayment, memoText } from './stellar';
import { DomainError } from './errors';
import type { Payment } from '../types';

const source = Keypair.random();
const destination = Keypair.random().publicKey();
const payment: Payment = {
  id: 'pay-test', requestId: 'request-test', consumerId: 'consumer-test', providerId: 'provider-test',
  amountNGN: 10000, asset: 'XLM', amountAsset: '1', status: 'Pending', network: 'testnet', demo: false,
  stellarSource: source.publicKey(), stellarDestination: destination, stellarMemo: 'PC-test-reference', createdAt: new Date().toISOString(),
};

function transactionXdr(memo = payment.stellarMemo!, amount = '1') {
  return new TransactionBuilder(new Account(source.publicKey(), '1'), { fee: '100', networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination, asset: Asset.native(), amount }))
    .addMemo(Memo.text(memo))
    .setTimeout(300)
    .build()
    .toXDR();
}

describe('Stellar payment validation', () => {
  it('decodes text memos returned as UTF-8 bytes', () => {
    expect(memoText(new TextEncoder().encode('PC-test-reference'))).toBe('PC-test-reference');
    expect(memoText('PC-test-reference')).toBe('PC-test-reference');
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
    const otherDestination = Keypair.random().publicKey();
    const changed = new TransactionBuilder(new Account(source.publicKey(), '1'), { fee: '100', networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.payment({ destination: otherDestination, asset: Asset.native(), amount: '1' }))
      .addMemo(Memo.text(payment.stellarMemo!))
      .setTimeout(300)
      .build()
      .toXDR();
    expect(() => decodeAndValidateStellarPayment(payment, changed)).toThrow(DomainError);
  });
});
