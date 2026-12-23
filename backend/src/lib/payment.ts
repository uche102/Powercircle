import type { PaymentStatus } from '../types.js';
import { DomainError } from './errors.js';
import { isValidStellarAddress } from './stellar.js';

export interface PaymentProviderEligibility {
  id?: string;
  testnetDemo?: boolean;
  stellarPublicKey?: string;
  stellarNetwork?: string;
  stellarWalletVerified?: boolean;
  stellarWalletCheckedAt?: string;
  available: boolean;
  verification: string;
  plans: ReadonlyArray<{ priceNGN: number }>;
}

export interface PaymentEligibilitySummary {
  eligible: boolean;
  reason: string;
}

function walletValidationProblem(provider: PaymentProviderEligibility): string | undefined {
  if (!provider.stellarPublicKey) return 'No provider Testnet receiving wallet is configured.';
  if (!isValidStellarAddress(provider.stellarPublicKey)) return 'The provider receiving wallet is not a valid Stellar public key.';
  if (provider.stellarNetwork !== 'testnet') return 'The provider receiving wallet network is not confirmed as Stellar Testnet.';
  if (provider.stellarWalletVerified !== true || !provider.stellarWalletCheckedAt) {
    return 'The provider receiving wallet has not completed authorized Testnet validation.';
  }
  return undefined;
}

/** A display/audit summary, separate from the actual preparation guards. */
export function paymentEligibilitySummary(provider: PaymentProviderEligibility, sharedTestnetDestination = false): PaymentEligibilitySummary {
  if (!provider.available) return { eligible: false, reason: 'This listing is not currently available for payment demonstrations.' };
  if (sharedTestnetDestination) {
    if (!provider.plans.some((plan) => Number.isSafeInteger(plan.priceNGN) && plan.priceNGN > 0)) {
      return { eligible: false, reason: 'A provider-listed positive plan price is required to prepare the Testnet demonstration.' };
    }
    return {
      eligible: true,
      reason: 'Testnet demonstration only: PowerCircle verification and a provider wallet are not required. XLM goes to the server-configured Testnet recipient shared across listings; review its address before signing. This is not NGN settlement or electricity delivery.',
    };
  }
  if (provider.verification !== 'Verified (platform)') return { eligible: false, reason: 'Not verified by PowerCircle for payments.' };
  if (!provider.plans.some((plan) => Number.isSafeInteger(plan.priceNGN) && plan.priceNGN > 0)) {
    return { eligible: false, reason: 'No confirmed positive plan price.' };
  }
  const walletProblem = walletValidationProblem(provider);
  if (walletProblem) return { eligible: false, reason: walletProblem };
  return { eligible: true, reason: 'Testnet payment preparation is enabled; this is not electricity delivery or NGN settlement.' };
}

/** Enforces provider requirements appropriate to the selected recipient/routing mode. */
export function assertProviderPaymentEligibility(provider: PaymentProviderEligibility, requireConfirmedPrice = false, sharedTestnetDestination = false): void {
  if (!provider.available) {
    throw new DomainError('This provider listing is not currently available for payment.', 409);
  }
  if (!sharedTestnetDestination && provider.verification !== 'Verified (platform)') {
    throw new DomainError('This provider must be onboarded and verified before real-provider payments.', 409);
  }
  if (requireConfirmedPrice && !provider.plans.some((plan) => Number.isSafeInteger(plan.priceNGN) && plan.priceNGN > 0)) {
    throw new DomainError('Contact provider for pricing. A provider-listed positive plan price is required before payment.', 409);
  }
  // The shared Testnet demo never pays the listed provider and does not use
  // their wallet. Verification and their wallet are intentionally irrelevant
  // only in this server-routed demo mode; real-provider routes keep both checks.
  if (!sharedTestnetDestination) {
    const walletProblem = walletValidationProblem(provider);
    if (walletProblem) throw new DomainError(walletProblem, 409);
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
