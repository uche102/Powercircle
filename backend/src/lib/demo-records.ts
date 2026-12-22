const DEMO_PROVIDER_PREFIX = 'demo-provider-';
const DEMO_VERIFICATION_PREFIX = 'demo-verification-';
const DEMO_REVIEW_PREFIX = 'demo-review-';

/** Platform-owned demonstration configuration; never a real-company identity. */
export const TESTNET_DEMO_PROVIDER_ID = 'demo-provider-powercircle-testnet';
export const TESTNET_DEMO_PROVIDER_USER_ID = 'demo-user-powercircle-testnet';
export const TESTNET_DEMO_PLAN_ID = 'demo-plan-powercircle-testnet';
export const TESTNET_DEMO_PLAN_PRICE_NGN = 5000;

export function isTestnetDemoProviderRecord(record: { id?: string; testnetDemo?: boolean }): boolean {
  return record.testnetDemo === true || record.id === TESTNET_DEMO_PROVIDER_ID;
}

/**
 * The provider ID/testnet marker is authoritative. Legacy demo user IDs and
 * email addresses can remain on disabled relational accounts without making a
 * real company a fictional demo listing.
 */
export function isDemoProviderRecord(record: { id: string; demo?: boolean; testnetDemo?: boolean; userId?: string; user?: { id?: string; email?: string } }): boolean {
  if (isTestnetDemoProviderRecord(record)) return true;
  if (typeof record.demo === 'boolean') return record.demo;
  return record.id.startsWith(DEMO_PROVIDER_PREFIX);
}

export function isDemoVerificationRecord(record: { id: string; providerId?: string; demo?: boolean; testnetDemo?: boolean }): boolean {
  if (typeof record.demo === 'boolean') return record.demo;
  if (record.testnetDemo === true) return true;
  return record.id.startsWith(DEMO_VERIFICATION_PREFIX)
    || record.providerId?.startsWith(DEMO_PROVIDER_PREFIX) === true;
}

export function isDemoReviewRecord(record: { id: string; providerId: string; demo?: boolean }): boolean {
  // The database flag is authoritative for user-created reviews. ID-based
  // fallback keeps older records labelled when the flag was not available.
  if (typeof record.demo === 'boolean') return record.demo;
  return record.id.startsWith(DEMO_REVIEW_PREFIX)
    || isDemoProviderRecord({ id: record.providerId });
}
