const DEMO_PROVIDER_PREFIX = 'demo-provider-';
const DEMO_VERIFICATION_PREFIX = 'demo-verification-';
const DEMO_REVIEW_PREFIX = 'demo-review-';

/**
 * The provider ID is authoritative. Legacy demo user IDs and email addresses
 * can remain on disabled relational accounts without making a real company a
 * fictional demo listing.
 */
export function isDemoProviderRecord(record: { id: string; demo?: boolean; userId?: string; user?: { id?: string; email?: string } }): boolean {
  if (typeof record.demo === 'boolean') return record.demo;
  return record.id.startsWith(DEMO_PROVIDER_PREFIX);
}

export function isDemoVerificationRecord(record: { id: string; providerId?: string; demo?: boolean }): boolean {
  if (typeof record.demo === 'boolean') return record.demo;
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
