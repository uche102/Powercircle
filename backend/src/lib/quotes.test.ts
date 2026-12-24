import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Account, Asset, Keypair, Memo, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import type { Payment, PaymentQuote } from '../types';
import { DomainError } from './errors';
import {
  assertQuoteMatchesPayment, assertQuoteNotExpired, assertQuotePaymentMatches, convertNgNToXlm, estimateNgnFromXlm,
} from './quotes';
import { decodeAndValidateStellarPayment } from './stellar';

const NOW = Date.parse('2026-01-01T00:00:00.000Z');
const source = Keypair.random();
const destination = Keypair.random().publicKey();

function quote(): PaymentQuote {
  return {
    quoteId: 'quote-test', requestId: 'request-test', planId: 'plan-test', planName: 'Test plan',
    consumerId: 'consumer-user', consumerProfileId: 'consumer-profile', providerId: 'provider-test',
    source: source.publicKey(), destination, amountNGN: 1000, ngnPerXlm: '1500.00', amountXlm: '0.6666667',
    networkFee: '0.0000100', networkFeeStroops: '100',
    createdAt: new Date(NOW).toISOString(), expiresAt: new Date(NOW + 300000).toISOString(),
  };
}

function payment(): Payment {
  const q = quote();
  return {
    id: 'payment-test', requestId: q.requestId, planId: q.planId, planName: q.planName, paymentType: 'request',
    consumerId: q.consumerId, providerId: q.providerId, amountNGN: q.amountNGN,
    asset: 'XLM', amountAsset: q.amountXlm, status: 'Pending', network: 'testnet', demo: false,
    stellarSource: q.source, stellarDestination: q.destination, stellarMemo: 'PC-quote-test',
    stellarQuoteId: q.quoteId, stellarQuoteCreatedAt: q.createdAt, stellarQuoteExpiresAt: q.expiresAt,
    stellarNgNPerXlm: q.ngnPerXlm, stellarQuotedXlm: q.amountXlm,
    stellarNetworkFee: q.networkFee, stellarNetworkFeeStroops: q.networkFeeStroops,
    createdAt: q.createdAt,
  };
}

beforeEach(() => { vi.stubEnv('NGN_QUOTE_TTL_MS', '300000'); });
afterEach(() => { vi.unstubAllEnvs(); });

describe('NGN demonstration quotation precision', () => {
  it('calculates exact XLM with seven-decimal half-up rounding', () => {
    expect(convertNgNToXlm(1000, '1500.00', NOW)).toMatchObject({
      amountXlm: '0.6666667', ngnPerXlm: '1500.00', createdAt: new Date(NOW).toISOString(),
      expiresAt: new Date(NOW + 300000).toISOString(),
    });
    expect(convertNgNToXlm(1500, '1500.00', NOW).amountXlm).toBe('1.0000000');
    expect(convertNgNToXlm(1, '3.00', NOW).amountXlm).toBe('0.3333333');
    expect(convertNgNToXlm(1, '2000000.00', NOW).amountXlm).toBe('0.0000005');
    expect(convertNgNToXlm(1, '20000000.00', NOW).amountXlm).toBe('0.0000001');
  });

  it('uses the backend-configured demonstration rate', () => {
    vi.stubEnv('NGN_PER_XLM', '2000.00');
    expect(convertNgNToXlm(1000, undefined, NOW).amountXlm).toBe('0.5000000');
    expect(convertNgNToXlm(1000, '2000', NOW).amountXlm).toBe('0.5000000');
  });

  it('estimates NGN from XLM using exact arithmetic and rounds to kobo', () => {
    expect(estimateNgnFromXlm('1000.0000000', '1500.00')).toBe('1500000.00');
    expect(estimateNgnFromXlm('0.0000100', '1500.00')).toBe('0.02');
    expect(estimateNgnFromXlm('0.0000004', '1500.00')).toBe('0.00');
    expect(() => estimateNgnFromXlm('0', '1500.00')).toThrow(DomainError);
  });

  it('issues unique quote IDs and rejects amounts that round to zero', () => {
    const first = convertNgNToXlm(1000, '1500.00', NOW);
    const second = convertNgNToXlm(1000, '1500.00', NOW);
    expect(first.quoteId).not.toBe(second.quoteId);
    expect(() => convertNgNToXlm(1, '30000000.00', NOW)).toThrow(DomainError);
  });
});

describe('quote binding and expiry', () => {
  it('rejects expiry at the exact expiry timestamp', () => {
    const q = quote();
    expect(() => assertQuoteNotExpired(q, NOW + 299999)).not.toThrow();
    expect(() => assertQuoteNotExpired(q, NOW + 300000)).toThrow(expect.objectContaining({ statusCode: 410 }));
    expect(() => assertQuoteMatchesPayment(payment(), {}, NOW + 300000)).toThrow(DomainError);
  });

  it('binds a payment to the consumer user without confusing the profile ID', () => {
    const q = quote();
    const p = payment();
    expect(q.consumerProfileId).not.toBe(q.consumerId);
    expect(() => assertQuotePaymentMatches(q, p)).not.toThrow();
    expect(() => assertQuotePaymentMatches(q, { ...p, consumerId: 'consumer-other' })).toThrow('does not match');
  });

  it('rejects a modified quote ID, amount, destination, plan, or expiry', () => {
    const q = quote();
    const p = payment();
    expect(() => assertQuoteMatchesPayment(p, { quoteId: 'quote-modified' })).toThrow('quote ID');
    expect(() => assertQuotePaymentMatches(q, { ...p, amountAsset: '1.0000000' })).toThrow('does not match');
    expect(() => assertQuotePaymentMatches(q, { ...p, stellarDestination: Keypair.random().publicKey() })).toThrow('does not match');
    expect(() => assertQuotePaymentMatches(q, { ...p, planId: 'plan-other' })).toThrow('does not match');
    expect(() => assertQuotePaymentMatches(q, { ...p, stellarQuoteExpiresAt: new Date(NOW + 1).toISOString() })).toThrow('does not match');
    expect(() => assertQuoteMatchesPayment({ ...p, stellarActualXlm: '1.0000000' }, {}, NOW)).toThrow('submitted XLM');
    expect(() => assertQuoteMatchesPayment({ ...p, amountNGN: 2000 }, {}, NOW)).toThrow('NGN amount');
  });

  it('rejects malformed quotation timestamps', () => {
    const p = payment();
    expect(() => assertQuoteMatchesPayment({ ...p, stellarQuoteCreatedAt: 'not-a-date' }, {}, NOW)).toThrow('timestamp');
    expect(() => assertQuotePaymentMatches({ ...quote(), expiresAt: 'not-a-date' }, p)).toThrow('timestamp');
  });

  it('validates the exact native XLM amount and fee in the transaction', () => {
    const p = payment();
    const build = (amount: string, fee = '100') => new TransactionBuilder(new Account(source.publicKey(), '1'), { fee, networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.payment({ destination: p.stellarDestination!, asset: Asset.native(), amount }))
      .addMemo(Memo.text(p.stellarMemo!)).setTimeout(300).build();
    expect(() => decodeAndValidateStellarPayment(p, build(p.amountAsset).toXDR())).not.toThrow();
    expect(() => decodeAndValidateStellarPayment(p, build('0.6666668').toXDR())).toThrow('amount');
    expect(() => decodeAndValidateStellarPayment(p, build(p.amountAsset, '200').toXDR())).toThrow('fee');
  });
});
