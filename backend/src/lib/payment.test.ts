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

  it('keeps Testnet payment eligibility gated on availability, pricing, and a validated receiving wallet, not platform verification', () => {
    expect(() => assertProviderPaymentEligibility({ ...payableProvider, available: false }, true)).toThrow('not currently available');
    const unverifiedProvider = { ...payableProvider, verification: 'Not verified' };
    expect(() => assertProviderPaymentEligibility(unverifiedProvider, true)).not.toThrow();
    expect(paymentEligibilitySummary(unverifiedProvider).eligible).toBe(true);
    expect(paymentEligibilitySummary(unverifiedProvider).reason).toContain('verification is a separate review status');
  });

  it('allows available unverified providers in the shared Testnet demo only when a real listed plan exists', () => {
    const pendingProvider = { ...payableProvider, verification: 'Pending verification', stellarPublicKey: undefined, stellarWalletVerified: false };
    expect(() => assertProviderPaymentEligibility(pendingProvider, true, true)).not.toThrow();
    expect(paymentEligibilitySummary(pendingProvider, true)).toMatchObject({ eligible: true });
    expect(paymentEligibilitySummary(pendingProvider, true).reason).toContain('provider-configured Testnet wallet when available');
    expect(() => assertProviderPaymentEligibility({ ...pendingProvider, available: false }, true, true)).toThrow('not currently available');
    expect(() => assertProviderPaymentEligibility({ ...pendingProvider, plans: [] }, true, true)).toThrow('provider-listed positive plan price');
  });

  it('rejects direct payment initiation without a confirmed plan price', () => {
    expect(() => assertProviderPaymentEligibility({ ...payableProvider, plans: [] }, true)).toThrow('Contact provider for pricing');
    expect(() => assertConfirmedPlanPrice({ priceNGN: 0 })).toThrow('confirmed positive price');
    expect(() => assertConfirmedPlanPrice({ priceNGN: -1 })).toThrow('confirmed positive price');
  });

  it('allows Testnet transfers to a validated provider-configured wallet regardless of platform review status', () => {
    const realProvider = { ...payableProvider, id: 'provider-darway-coast-nigeria', verification: 'Not verified' };
    expect(() => assertProviderPaymentEligibility(realProvider, true)).not.toThrow();
    expect(paymentEligibilitySummary(realProvider).eligible).toBe(true);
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
