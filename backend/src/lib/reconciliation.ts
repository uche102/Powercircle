import type { PaymentStatus } from '../types.js';
import type { StellarPaymentOutcome } from './stellar.js';
import type { SorobanReconciliationOutcome } from './soroban.js';

export interface CombinedPaymentVerification {
  /** Safe application status to persist for a non-terminal payment. */
  status: PaymentStatus;
  dualVerified: boolean;
  manualReview: boolean;
  message: string;
}

/**
 * Combine evidence without merging the two verification domains. A Soroban
 * invocation/event is never a substitute for canonical Horizon payment proof.
 */
export function combinePaymentVerification(
  horizon: StellarPaymentOutcome,
  soroban: SorobanReconciliationOutcome,
  currentStatus: PaymentStatus,
): CombinedPaymentVerification {
  const sorobanVerified = soroban.status === 'Verified' && soroban.invocationStatus !== 'Failed';
  const sorobanFailed = soroban.status === 'Failed' || soroban.invocationStatus === 'Failed';
  const terminal = ['Verified', 'Failed', 'Refunded'].includes(currentStatus);
  if (terminal) {
    const conflict = (currentStatus === 'Verified' && horizon.status === 'Failed')
      || (currentStatus === 'Failed' && horizon.status === 'Verified')
      || (currentStatus === 'Verified' && sorobanFailed);
    return {
      status: currentStatus,
      dualVerified: currentStatus === 'Verified' && horizon.status === 'Verified' && sorobanVerified,
      manualReview: conflict || (currentStatus === 'Verified' && !sorobanVerified),
      message: conflict
        ? `The existing ${currentStatus} payment state conflicts with fresh chain evidence. It was retained for manual review.`
        : currentStatus === 'Verified' && soroban.status !== 'Verified'
          ? 'Horizon remains verified, but the Soroban reference or its latest invocation is not verified. The existing state was retained; this is not dual verification.'
          : `The existing ${currentStatus} state was retained while chain evidence is refreshed.`,
    };
  }
  if (horizon.status === 'Failed') {
    return { status: 'Failed', dualVerified: false, manualReview: false, message: 'Canonical Horizon evidence confirms that the Testnet payment failed. No verified payment was recorded.' };
  }
  if (horizon.status === 'Verified' && sorobanVerified) {
    return { status: 'Verified', dualVerified: true, manualReview: false, message: 'Canonical Horizon payment evidence and the Soroban contract record are both verified. This is not proof of electricity delivery or naira settlement.' };
  }
  const manualReview = horizon.status === 'Verified' && (sorobanFailed || !sorobanVerified);
  return {
    status: 'Verification pending', dualVerified: false, manualReview,
    message: manualReview
      ? 'Horizon verified the Testnet payment, but the Soroban reference or latest invocation failed or is not verified. The payment remains pending for manual review; the payment itself was not marked failed.'
      : horizon.status === 'Verified'
        ? 'Horizon verified the Testnet payment, but the Soroban reference is not yet verified. The combined payment remains pending.'
        : 'Horizon has not yet verified the payment. Soroban state is tracked separately and cannot prove payment or electricity delivery.',
  };
}
