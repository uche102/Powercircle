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

export async function reconcilePendingStellarPayment(
  initial: StellarSubmissionResult,
  request: SubmitRequest = api,
  options: { attempts?: number; intervalMs?: number; wait?: (ms: number) => Promise<void> } = {},
): Promise<StellarSubmissionResult> {
  const attempts = options.attempts ?? 5;
  const intervalMs = options.intervalMs ?? 1000;
  const wait = options.wait ?? ((ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms)));
  let result = initial;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (!result.payment.stellarTxHash || !['Pending', 'Submitted', 'Verification pending'].includes(result.payment.status)) break;
    await wait(intervalMs);
    try {
      result = await request(`/payments/${result.payment.id}/stellar/reconcile`, { method: 'POST' });
    } catch {
      // A transport/API error is not evidence of failure; leave it for the
      // payment-history poller or an explicit later status check.
      break;
    }
  }
  return result;
}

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
  const submitted = await submitRequest(`/payments/${paymentId}/stellar/submit`, json({ signedXdr, ...(quoteId ? { quoteId } : {}) }));
  return reconcilePendingStellarPayment(submitted, submitRequest);
}
