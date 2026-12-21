import { api, json } from './api';
import type { Payment, PaymentStatus } from './types';

export interface StellarSubmissionResult {
  payment: Payment;
  txHash?: string;
  explorerUrl?: string;
  verification?: PaymentStatus;
  message?: string;
}

type SubmitRequest = (
  path: string,
  options?: RequestInit,
) => Promise<StellarSubmissionResult>;

export async function submitSignedStellarPayment(
  paymentId: string,
  signedXdr: string,
  request: SubmitRequest = api,
): Promise<StellarSubmissionResult> {
  if (!signedXdr) throw new Error('A signed transaction is required before submission.');
  return request(`/payments/${paymentId}/stellar/submit`, json({ signedXdr }));
}
