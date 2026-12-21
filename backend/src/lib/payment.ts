import type { PaymentStatus } from '../types.js';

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
