import type { Payment, SorobanPaymentStatus } from '../types.js';
import { DomainError } from './errors.js';

export const SOROBAN_PAYMENT_STATUSES: readonly SorobanPaymentStatus[] = [
  'Pending', 'Submitted', 'Verification pending', 'Verified', 'Failed', 'Refunded',
];

const contractStatus: Record<SorobanPaymentStatus, string> = {
  Pending: 'Pending',
  Submitted: 'Submitted',
  'Verification pending': 'VerificationPending',
  Verified: 'Verified',
  Failed: 'Failed',
  Refunded: 'Refunded',
};

const fromContractStatus: Record<string, SorobanPaymentStatus> = {
  Pending: 'Pending', Submitted: 'Submitted', VerificationPending: 'Verification pending',
  Verified: 'Verified', Failed: 'Failed', Refunded: 'Refunded',
};

export function sorobanStatusToContract(status: SorobanPaymentStatus): string {
  return contractStatus[status];
}

export function sorobanStatusFromContract(value: unknown): SorobanPaymentStatus {
  const name = Array.isArray(value) ? value[0] : value;
  const status = typeof name === 'string' ? fromContractStatus[name] : undefined;
  if (!status) throw new DomainError('The contract returned an unknown payment status.', 502);
  return status;
}

/** Mirror the undeployed contract's payment state machine by default. The
 * sameInvocation flag is only for resolving an uncertain backend observation;
 * it is not permission for a new contract transition. */
export function canTransitionSorobanStatus(
  current: SorobanPaymentStatus,
  next: SorobanPaymentStatus,
  sameInvocation = false,
): boolean {
  if (current === next) return true;
  // RPC uncertainty is not a new contract state. The same signed invocation
  // may later resolve to the state it originally requested.
  if (sameInvocation && current === 'Verification pending') return ['Submitted', 'Verified', 'Failed'].includes(next);
  const transitions: Partial<Record<SorobanPaymentStatus, readonly SorobanPaymentStatus[]>> = {
    Pending: ['Submitted', 'Verification pending', 'Failed'],
    Submitted: ['Verification pending', 'Verified', 'Failed'],
    'Verification pending': ['Verified', 'Failed'],
    Verified: ['Refunded'],
    Failed: [], Refunded: [],
  };
  return transitions[current]?.includes(next) ?? false;
}

export function assertSorobanTransition(current: SorobanPaymentStatus, next: SorobanPaymentStatus, sameInvocation = false): void {
  if (!canTransitionSorobanStatus(current, next, sameInvocation)) {
    throw new DomainError(`Cannot change Soroban payment reference from ${current} to ${next}. Create a new payment reference for a new attempt.`, 409);
  }
}

/** Invocation history records observations of one envelope, not a new contract
 * state machine. A single invocation may resolve directly to any contract
 * outcome; terminal observations are not reopened. */
export function canTransitionSorobanInvocationStatus(current: SorobanPaymentStatus, next: SorobanPaymentStatus): boolean {
  if (current === next) return true;
  if (['Verified', 'Failed', 'Refunded'].includes(current)) return false;
  return ['Pending', 'Submitted', 'Verification pending'].includes(current)
    && SOROBAN_PAYMENT_STATUSES.includes(next);
}

export function assertSorobanInvocationTransition(current: SorobanPaymentStatus, next: SorobanPaymentStatus): void {
  if (!canTransitionSorobanInvocationStatus(current, next)) {
    throw new DomainError(`Cannot change Soroban invocation observation from ${current} to ${next}.`, 409);
  }
}

export function validSorobanHash(value: string, label = 'transaction hash'): string {
  if (!/^[a-fA-F0-9]{64}$/.test(value)) throw new DomainError(`The Soroban ${label} is invalid.`, 400);
  return value.toLowerCase();
}

export function sorobanReferenceForPayment(payment: Payment): string {
  const reference = payment.soroban?.reference ?? payment.stellarMemo ?? `PC-${payment.id}`;
  if (!reference || new TextEncoder().encode(reference).length > 128) {
    throw new DomainError('The Soroban payment reference is empty or exceeds 128 UTF-8 bytes.', 409);
  }
  return reference;
}

export function validateSorobanReference(reference: string): string {
  if (!reference || new TextEncoder().encode(reference).length > 128) {
    throw new DomainError('Soroban references must contain 1–128 UTF-8 bytes.', 400);
  }
  return reference;
}

export function optionalSorobanHash(value: string | undefined, label: string): string | undefined {
  return value ? validSorobanHash(value, label) : undefined;
}
