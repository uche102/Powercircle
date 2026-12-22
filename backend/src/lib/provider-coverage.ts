import { isTestnetDemoProviderRecord } from './demo-records.js';
import type { Provider, ProviderFilters, ProviderProjectEvidence, ServiceArea } from '../types.js';

const normalize = (value: string) => value.trim().toLocaleLowerCase('en-NG');
const same = (left: string | undefined, right: string | undefined) => Boolean(left && right && normalize(left) === normalize(right));

/** Clone legacy request-coverage input without adding evidence semantics. */
export function normalizeServiceAreas(areas: ServiceArea[]): ServiceArea[] {
  return areas.map((area) => ({ state: area.state, cities: [...area.cities] }));
}

/** Evidence is a separate collection and is never inferred from service areas. */
export function providerEvidence(provider: Provider): ProviderProjectEvidence[] {
  return provider.evidence ?? [];
}

function filterIncludes(value: string | undefined, query: string): boolean {
  return Boolean(value && query && normalize(value).includes(normalize(query)));
}

function requestAreaMatches(area: ServiceArea, filters: ProviderFilters): boolean {
  if (filters.state && !same(area.state, filters.state)) return false;
  if (filters.city && !area.cities.some((city) => filterIncludes(city, filters.city!))) return false;
  return true;
}

function evidenceMatches(evidence: ProviderProjectEvidence, filters: ProviderFilters): boolean {
  if (filters.evidenceState && !same(evidence.state, filters.evidenceState)) return false;
  if (filters.lga && !filterIncludes(evidence.lga, filters.lga)) return false;
  if (filters.community && !filterIncludes(evidence.community, filters.community)) return false;
  if (filters.projectStatus && evidence.projectStatus !== filters.projectStatus) return false;
  return true;
}

/**
 * Request-location and evidence filters are independent. A provider matches
 * only when its declared request coverage and its public evidence each satisfy
 * their respective filters; one project row cannot authorize the other.
 */
export function filterProvidersByLocation(providers: Provider[], filters: ProviderFilters): Provider[] {
  const hasRequestFilter = Boolean(filters.state || filters.city);
  const hasEvidenceFilter = Boolean(filters.evidenceState || filters.lga || filters.community || filters.projectStatus);
  if (!hasRequestFilter && !hasEvidenceFilter) return providers;
  return providers.filter((provider) => {
    const requestMatches = !hasRequestFilter || provider.serviceAreas.some((area) => requestAreaMatches(area, filters));
    const evidenceFilterMatches = !hasEvidenceFilter || providerEvidence(provider).some((evidence) => evidenceMatches(evidence, filters));
    return requestMatches && evidenceFilterMatches;
  });
}

function requestLocationMatches(area: ServiceArea, state: string, city: string): boolean {
  return same(area.state, state) && area.cities.some((listedCity) => same(listedCity, city));
}

/** Declared coverage is checked separately from public project evidence. */
export function hasRequestCoverage(provider: Provider, state: string, city: string): boolean {
  return provider.serviceAreas.some((area) => requestLocationMatches(area, state, city));
}

/** Testnet demo requests are platform-owned and bypass physical coverage. */
export function canUseListedCoverage(provider: Provider, state: string, city: string): boolean {
  if (isTestnetDemoProviderRecord(provider)) return true;
  return hasRequestCoverage(provider, state, city);
}
