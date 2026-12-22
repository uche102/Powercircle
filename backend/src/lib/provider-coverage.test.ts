import { describe, expect, it } from 'vitest';
import { TESTNET_DEMO_PROVIDER } from './demo-data';
import { canUseListedCoverage, filterProvidersByLocation, hasRequestCoverage } from './provider-coverage';
import type { Provider, ProviderProjectEvidence } from '../types';

const evidence = (id: string, community: string, lga: string, projectStatus: ProviderProjectEvidence['projectStatus']): ProviderProjectEvidence => ({
  id, state: 'Nasarawa', community, lga, projectName: `${community} project`, projectStatus,
  locationPrecision: 'community', sourceUrl: `https://example.com/${id}`, evidenceDate: '2025-01-01T00:00:00.000Z',
  checkedAt: '2026-12-21T00:00:00.000Z', createdAt: '2026-12-21T00:00:00.000Z', updatedAt: '2026-12-21T00:00:00.000Z',
});

const evidenceProvider: Provider = {
  ...TESTNET_DEMO_PROVIDER,
  id: 'provider-real-evidence', userId: 'user-real-evidence', name: 'Real Provider Evidence',
  demo: false, testnetDemo: false, available: false, verification: 'Pending verification',
  stellarPublicKey: undefined, stellarWalletVerified: false, stellarWalletCheckedAt: undefined,
  serviceAreas: [{ state: 'Nasarawa', cities: ['Declared city'] }],
  evidence: [evidence('operating', 'Kiguna', 'Lafia', 'operational'), evidence('planned', 'Planned community', 'Doma', 'planned')],
};

describe('provider evidence discovery', () => {
  it('filters declared coverage and evidence independently without changing availability', () => {
    expect(filterProvidersByLocation([evidenceProvider], { state: 'nasarawa' })).toHaveLength(1);
    expect(filterProvidersByLocation([evidenceProvider], { evidenceState: 'Nasarawa', lga: 'laf' })).toHaveLength(1);
    expect(filterProvidersByLocation([evidenceProvider], { community: 'kigu' })).toHaveLength(1);
    expect(filterProvidersByLocation([evidenceProvider], { projectStatus: 'planned' })).toHaveLength(1);
    expect(filterProvidersByLocation([evidenceProvider], { projectStatus: 'under construction' })).toHaveLength(0);
    expect(evidenceProvider.available).toBe(false);
    expect(evidenceProvider.verification).toBe('Pending verification');
  });

  it('does not treat project evidence as declared request coverage', () => {
    expect(hasRequestCoverage(evidenceProvider, 'Nasarawa', 'Declared city')).toBe(true);
    expect(hasRequestCoverage(evidenceProvider, 'Nasarawa', 'Kiguna')).toBe(false);
    expect(canUseListedCoverage(evidenceProvider, 'Nasarawa', 'Kiguna')).toBe(false);
    expect(canUseListedCoverage(evidenceProvider, 'Nasarawa', 'Planned community')).toBe(false);
    // The coverage helper is separate from onboarding/availability checks in
    // createRequest; evidence never overrides those provider-level guards.
    expect(canUseListedCoverage(evidenceProvider, 'Nasarawa', 'Declared city')).toBe(true);
  });

  it('keeps the platform-owned Testnet demo separate from physical coverage and wallets', () => {
    expect(TESTNET_DEMO_PROVIDER.serviceAreas).toHaveLength(0);
    expect(TESTNET_DEMO_PROVIDER.stellarPublicKey).toBeUndefined();
    expect(TESTNET_DEMO_PROVIDER.stellarWalletVerified).toBe(false);
    expect(canUseListedCoverage(TESTNET_DEMO_PROVIDER, 'Testnet demonstration', 'No physical service area')).toBe(true);
  });
});
