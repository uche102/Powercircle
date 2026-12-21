import { describe, expect, it } from 'vitest';
import type { PaymentStatus } from '../types.js';
import type { StellarPaymentOutcome } from './stellar.js';
import type { SorobanReconciliationOutcome } from './soroban.js';
import { combinePaymentVerification } from './reconciliation.js';
import { canTransitionSorobanInvocationStatus } from './soroban-record.js';

const horizon = (status: StellarPaymentOutcome['status']): StellarPaymentOutcome => ({
  status, txHash: 'a'.repeat(64), ledger: 1, message: 'mocked Horizon evidence',
});
const soroban = (status: SorobanReconciliationOutcome['status'], invocationStatus?: SorobanReconciliationOutcome['invocationStatus']): SorobanReconciliationOutcome => ({
  status, invocationStatus, reference: 'PC-test', contractId: 'C'.repeat(56), message: 'mocked contract evidence',
});

describe('combined payment evidence', () => {
  it('requires both independent domains for dual verification', () => {
    expect(combinePaymentVerification(horizon('Verified'), soroban('Verified'), 'Submitted' as PaymentStatus)).toMatchObject({
      status: 'Verified', dualVerified: true, manualReview: false,
    });
    expect(combinePaymentVerification(horizon('Verified'), soroban('Submitted'), 'Submitted' as PaymentStatus)).toMatchObject({
      status: 'Verification pending', dualVerified: false,
    });
  });

  it('does not let an older verified contract record hide a failed latest invocation', () => {
    const result = combinePaymentVerification(horizon('Verified'), soroban('Verified', 'Failed'), 'Submitted' as PaymentStatus);
    expect(result).toMatchObject({ status: 'Verification pending', dualVerified: false, manualReview: true });
  });

  it('retains a terminal payment state and flags conflicting fresh evidence', () => {
    const result = combinePaymentVerification(horizon('Failed'), soroban('Verified'), 'Verified' as PaymentStatus);
    expect(result).toMatchObject({ status: 'Verified', dualVerified: false, manualReview: true });
  });

  it('allows a new invocation to observe direct verification or refund outcomes', () => {
    expect(canTransitionSorobanInvocationStatus('Pending', 'Verified')).toBe(true);
    expect(canTransitionSorobanInvocationStatus('Pending', 'Refunded')).toBe(true);
    expect(canTransitionSorobanInvocationStatus('Verified', 'Submitted')).toBe(false);
  });
});
