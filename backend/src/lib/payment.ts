import type { PaymentStatus } from '../types.js';
import { DomainError } from './errors.js';

export interface PaymentProviderEligibility {
  available: boolean;
  verification: string;
  plans: ReadonlyArray<{ priceNGN: number }>;
}

/** Payment initiation requires an onboarded, platform-verified provider. */
export function assertProviderPaymentEligibility(provider: PaymentProviderEligibility, requireConfirmedPrice = false): void {
  if (!provider.available || provider.verification !== 'Verified (platform)') {
    throw new DomainError('This provider is not onboarded and verified for payments.', 409);
  }
  if (requireConfirmedPrice && !provider.plans.some((plan) => Number.isSafeInteger(plan.priceNGN) && plan.priceNGN > 0)) {
    throw new DomainError('Contact provider for pricing. A confirmed positive plan price is required before payment.', 409);
  }
}

/** A request-linked payment must use a real, positive stored plan price. */
export function assertConfirmedPlanPrice(plan: { priceNGN: number }): void {
  if (!Number.isSafeInteger(plan.priceNGN) || plan.priceNGN <= 0) {
    throw new DomainError('The selected plan does not have a confirmed positive price. Contact provider for pricing.', 409);
  }
}

const transitions: Partial<Record<PaymentStatus, readonly PaymentStatus[]>> = {
  Pending: ['Submitted', 'Verification pending', 'Failed'],
  Submitted: ['Submitted', 'Verification pending', 'Verified', 'Failed'],
  'Verification pending': ['Submitted', 'Verification pending', 'Verified', 'Failed'],
  // The backend has no refund route; refunds require a separately authorized workflow.
  Verified: ['Verified'],
  Failed: ['Failed'],
  Refunded: ['Refunded'],
  'Demo recorded': ['Demo recorded'],
};

/** The only payment transitions allowed by the application state machine. */
export function canTransitionPayment(current: PaymentStatus, next: PaymentStatus): boolean {
  if (current === next) return true;
  return transitions[current]?.includes(next) ?? false;
}

export function paymentRequiresTransactionHash(status: PaymentStatus): boolean {
  return ['Submitted', 'Verification pending', 'Verified', 'Failed', 'Refunded'].includes(status);
}
