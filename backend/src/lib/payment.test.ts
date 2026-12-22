import { describe, expect, it } from 'vitest';
import { assertConfirmedPlanPrice, assertProviderPaymentEligibility } from './payment';

const payableProvider = {
  available: true,
  verification: 'Verified (platform)',
  plans: [{ priceNGN: 1000 }],
};

describe('payment prerequisites', () => {
  it('accepts an onboarded verified provider with a confirmed positive plan price', () => {
    expect(() => assertProviderPaymentEligibility(payableProvider, true)).not.toThrow();
    expect(() => assertConfirmedPlanPrice({ priceNGN: 1000 })).not.toThrow();
  });

  it('rejects an unonboarded or unverified provider even when a destination exists elsewhere', () => {
    expect(() => assertProviderPaymentEligibility({ ...payableProvider, available: false }, true)).toThrow('not onboarded and verified');
    expect(() => assertProviderPaymentEligibility({ ...payableProvider, verification: 'Pending verification' }, true)).toThrow('not onboarded and verified');
  });

  it('rejects direct payment initiation without a confirmed plan price', () => {
    expect(() => assertProviderPaymentEligibility({ ...payableProvider, plans: [] }, true)).toThrow('Contact provider for pricing');
    expect(() => assertConfirmedPlanPrice({ priceNGN: 0 })).toThrow('confirmed positive price');
    expect(() => assertConfirmedPlanPrice({ priceNGN: -1 })).toThrow('confirmed positive price');
  });
});
