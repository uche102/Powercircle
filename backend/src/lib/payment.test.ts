import { describe, expect, it } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import { assertConfirmedPlanPrice, assertProviderPaymentEligibility, paymentEligibilitySummary } from './payment';
import { TESTNET_DEMO_PROVIDER_ID } from './demo-records';

const destination = Keypair.random().publicKey();
const payableProvider = {
  available: true,
  verification: 'Verified (platform)',
  plans: [{ priceNGN: 1000 }],
  stellarPublicKey: destination,
  stellarNetwork: 'testnet',
  stellarWalletVerified: true,
  stellarWalletCheckedAt: '2026-12-21T00:00:00.000Z',
};

describe('payment prerequisites', () => {
  it('accepts an onboarded verified provider with a confirmed price and authorized Testnet wallet', () => {
    expect(() => assertProviderPaymentEligibility(payableProvider, true)).not.toThrow();
    expect(() => assertConfirmedPlanPrice({ priceNGN: 1000 })).not.toThrow();
  });

  it('rejects an unonboarded or unverified provider even when a destination exists', () => {
    expect(() => assertProviderPaymentEligibility({ ...payableProvider, available: false }, true)).toThrow('not onboarded and verified');
    expect(() => assertProviderPaymentEligibility({ ...payableProvider, verification: 'Pending verification' }, true)).toThrow('not onboarded and verified');
  });

  it('rejects direct payment initiation without a confirmed plan price', () => {
    expect(() => assertProviderPaymentEligibility({ ...payableProvider, plans: [] }, true)).toThrow('Contact provider for pricing');
    expect(() => assertConfirmedPlanPrice({ priceNGN: 0 })).toThrow('confirmed positive price');
    expect(() => assertConfirmedPlanPrice({ priceNGN: -1 })).toThrow('confirmed positive price');
  });

  it('blocks a real company even if a destination is present but onboarding is not complete', () => {
    const realProvider = { ...payableProvider, id: 'provider-darway-coast-nigeria', available: false };
    expect(() => assertProviderPaymentEligibility(realProvider, true)).toThrow('not onboarded and verified');
    expect(paymentEligibilitySummary(realProvider).eligible).toBe(false);
  });

  it('requires authorized Testnet wallet metadata for the platform-owned demo', () => {
    const demoProvider = { ...payableProvider, id: TESTNET_DEMO_PROVIDER_ID, testnetDemo: true };
    expect(() => assertProviderPaymentEligibility(demoProvider, true)).not.toThrow();
    expect(paymentEligibilitySummary(demoProvider).eligible).toBe(true);
    expect(() => assertProviderPaymentEligibility({ ...demoProvider, stellarPublicKey: undefined }, true)).toThrow('No provider Testnet receiving wallet');
    expect(() => assertProviderPaymentEligibility({ ...demoProvider, stellarWalletVerified: false }, true)).toThrow('authorized Testnet validation');
    expect(paymentEligibilitySummary({ ...demoProvider, stellarPublicKey: 'not-a-public-key' }).eligible).toBe(false);
  });
});
