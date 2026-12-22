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
  requestOrQuoteId: SubmitRequest | string = api,
  request: SubmitRequest = api,
): Promise<StellarSubmissionResult> {
  if (!signedXdr) throw new Error('A signed transaction is required before submission.');
  // Preserve the original (paymentId, signedXdr, request) test/client API while
  // allowing the panel to bind a server-issued quote to submission.
  const quoteId = typeof requestOrQuoteId === 'string' ? requestOrQuoteId : undefined;
  const submitRequest = typeof requestOrQuoteId === 'function' ? requestOrQuoteId : request;
  return submitRequest(`/payments/${paymentId}/stellar/submit`, json({ signedXdr, ...(quoteId ? { quoteId } : {}) }));
}
