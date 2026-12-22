import { describe, expect, it } from 'vitest';
import { isDemoProviderRecord, isDemoReviewRecord, isDemoVerificationRecord } from './demo-records';

describe('demo record conventions', () => {
  it('uses the provider marker rather than legacy demo user account details', () => {
    expect(isDemoProviderRecord({ id: 'demo-provider-greengrid' })).toBe(true);
    expect(isDemoProviderRecord({ id: 'provider-darway-coast-nigeria', userId: 'demo-user-greengrid' })).toBe(false);
    expect(isDemoProviderRecord({ id: 'provider-1', user: { email: 'GREENGRID@DEMO.POWERCIRCLE' } })).toBe(false);
    expect(isDemoProviderRecord({ id: 'provider-1', userId: 'user-1', user: { email: 'real@example.com' } })).toBe(false);
    expect(isDemoProviderRecord({ id: 'provider-1', demo: true })).toBe(true);
  });

  it('recognizes demo verification history by record or provider ID', () => {
    expect(isDemoVerificationRecord({ id: 'demo-verification-1', providerId: 'provider-1' })).toBe(true);
    expect(isDemoVerificationRecord({ id: 'verification-1', providerId: 'demo-provider-greengrid' })).toBe(true);
    expect(isDemoVerificationRecord({ id: 'verification-1', providerId: 'provider-1' })).toBe(false);
    expect(isDemoVerificationRecord({ id: 'demo-verification-1', providerId: 'provider-1', demo: false })).toBe(false);
    expect(isDemoVerificationRecord({ id: 'verification-1', providerId: 'provider-1', demo: true })).toBe(true);
  });

  it('preserves explicit review flags while supporting missing-flag fallbacks', () => {
    expect(isDemoReviewRecord({ id: 'demo-review-1', providerId: 'demo-provider-greengrid', demo: false })).toBe(false);
    expect(isDemoReviewRecord({ id: 'review-1', providerId: 'demo-provider-greengrid', demo: false })).toBe(false);
    expect(isDemoReviewRecord({ id: 'demo-review-1', providerId: 'provider-1' })).toBe(true);
    expect(isDemoReviewRecord({ id: 'review-1', providerId: 'demo-provider-greengrid' })).toBe(true);
    expect(isDemoReviewRecord({ id: 'review-1', providerId: 'provider-1', demo: true })).toBe(true);
  });
});
