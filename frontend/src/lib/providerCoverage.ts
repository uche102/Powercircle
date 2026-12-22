import type { ProjectStatus, Provider, ProviderProjectEvidence } from './types';

/** Evidence is never inferred from legacy request-coverage rows. */
export function providerEvidence(provider: Provider): ProviderProjectEvidence[] {
  return provider.evidence ?? [];
}

/** Marketplace evidence collections intentionally use project evidence only. */
export function providerLocations(provider: Provider): ProviderProjectEvidence[] {
  return providerEvidence(provider);
}

export function projectStatusLabel(status?: ProjectStatus): string {
  if (!status) return 'Status not recorded';
  if (status === 'ongoing') return 'Ongoing';
  if (status === 'under construction') return 'Under construction';
  if (status === 'regulatory-recorded') return 'Regulatory-recorded';
  if (status === 'documented') return 'Documented; status not stated';
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export function evidenceLocationLabel(evidence: ProviderProjectEvidence): string {
  if (evidence.locationPrecision === 'state' && !evidence.community && !evidence.lga) {
    return `${evidence.state} · state-level project record`;
  }
  const place = evidence.community || 'Community not specified';
  const lga = evidence.lga ? ` · ${evidence.lga} LGA` : '';
  return `${place}${lga}, ${evidence.state}`;
}

export function locationLabel(evidence: ProviderProjectEvidence): string {
  return evidenceLocationLabel(evidence);
}

export function requestLocationLabel(state: string, city: string): string {
  return `${city || 'City not specified'}, ${state}`;
}
