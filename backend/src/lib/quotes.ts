import { randomUUID } from 'node:crypto';
import type { Payment, PaymentQuote } from '../types.js';
import { DomainError } from './errors.js';
import {
  formatStellarUnits, normalizeStellarAmount, stellarAmountToUnits, STELLAR_MAX_UNITS, STELLAR_UNITS_PER_XLM,
} from './xlm.js';

export const DEFAULT_DEMO_NGN_PER_XLM = '1500.00';
export const DEFAULT_QUOTE_TTL_MS = 5 * 60 * 1000;
export const DEFAULT_NETWORK_FEE_STROOPS = 100n;

/** Read the demonstration rate only on the backend; never trust a browser rate. */
export function demonstrationNgNPerXlm(): string {
  return (process.env.NGN_PER_XLM || process.env.DEMO_NGN_PER_XLM || DEFAULT_DEMO_NGN_PER_XLM).trim();
}

export function quoteTtlMs(): number {
  const configured = Number(process.env.NGN_QUOTE_TTL_MS || DEFAULT_QUOTE_TTL_MS);
  if (!Number.isSafeInteger(configured) || configured <= 0 || configured > 24 * 60 * 60 * 1000) {
    throw new DomainError('NGN_QUOTE_TTL_MS must be a positive integer no greater than one day.', 500);
  }
  return configured;
}

function parseRate(rate: string): { scaled: bigint; decimals: number } {
  if (!/^\d+(?:\.\d{1,6})?$/.test(rate)) throw new DomainError('The NGN-per-XLM demonstration rate must be a positive decimal with at most six decimal places.', 500);
  const [whole, fraction = ''] = rate.split('.');
  const scaled = BigInt(whole + fraction);
  if (scaled <= 0n) throw new DomainError('The NGN-per-XLM demonstration rate must be positive.', 500);
  return { scaled, decimals: fraction.length };
}

/** Estimate the NGN equivalent for a manually chosen XLM amount, rounded to kobo. */
export function estimateNgnFromXlm(amountXlm: string, rate: string = demonstrationNgNPerXlm()): string {
  const units = stellarAmountToUnits(amountXlm);
  const { scaled, decimals } = parseRate(rate);
  const divisor = STELLAR_UNITS_PER_XLM * (10n ** BigInt(decimals));
  const numerator = units * scaled * 100n;
  let kobo = numerator / divisor;
  if ((numerator % divisor) * 2n >= divisor) kobo += 1n;
  return `${kobo / 100n}.${(kobo % 100n).toString().padStart(2, '0')}`;
}

/**
 * Convert an integer NGN plan price to native XLM using integer arithmetic.
 * The result is rounded half up to Stellar's seven decimal places.
 */
export function convertNgNToXlm(
  amountNGN: number,
  rate: string = demonstrationNgNPerXlm(),
  now: number = Date.now(),
): Pick<PaymentQuote, 'quoteId' | 'ngnPerXlm' | 'amountXlm' | 'createdAt' | 'expiresAt'> {
  if (!Number.isSafeInteger(amountNGN) || amountNGN <= 0) {
    throw new DomainError('The NGN plan price must be a positive whole number.', 400);
  }
  const { scaled: rateScaled, decimals } = parseRate(rate);
  const rateUnit = 10n ** BigInt(decimals);
  // XLM units = NGN * rateUnit * 10^7 / rateScaled. All terms are integers.
  const numerator = BigInt(amountNGN) * rateUnit * STELLAR_UNITS_PER_XLM;
  let units = numerator / rateScaled;
  const remainder = numerator % rateScaled;
  if (remainder * 2n >= rateScaled) units += 1n;
  if (units <= 0n) throw new DomainError('The converted XLM amount is too small to quote.', 400);
  if (units > STELLAR_MAX_UNITS) throw new DomainError('The converted XLM amount exceeds the Stellar network limit.', 400);
  const created = new Date(now);
  if (!Number.isFinite(now) || Number.isNaN(created.getTime())) throw new DomainError('The quote timestamp is invalid.', 500);
  return {
    quoteId: `quote-${randomUUID()}`,
    ngnPerXlm: rate,
    amountXlm: normalizeStellarAmount(formatStellarUnits(units)),
    createdAt: created.toISOString(),
    expiresAt: new Date(now + quoteTtlMs()).toISOString(),
  };
}

export function assertQuoteNotExpired(quote: Pick<PaymentQuote, 'expiresAt'>, now: number = Date.now()): void {
  const expires = Date.parse(quote.expiresAt);
  if (!Number.isFinite(now) || !Number.isFinite(expires) || now >= expires) {
    throw new DomainError('This quotation has expired. Prepare a new quote before signing; no new transaction may be submitted.', 410);
  }
}

/** Check the quote snapshot against the payment and optional client quote ID. */
export function assertQuoteMatchesPayment(
  payment: Payment,
  input: { quoteId?: string; enforceExpiry?: boolean } = {},
  now: number = Date.now(),
): void {
  if (!payment.stellarQuoteId || !payment.stellarQuoteCreatedAt || !payment.stellarQuoteExpiresAt || !payment.stellarNgNPerXlm
    || !payment.stellarQuotedXlm || payment.amountNGN == null) {
    throw new DomainError('This payment does not have the required NGN quotation. Prepare a new quote.', 409);
  }
  const created = Date.parse(payment.stellarQuoteCreatedAt);
  const expires = Date.parse(payment.stellarQuoteExpiresAt);
  if (!Number.isFinite(created) || !Number.isFinite(expires) || expires <= created) {
    throw new DomainError('This payment has an invalid quotation timestamp. Prepare a new quote.', 409);
  }
  // Older browser clients did not send a quote ID. The server still binds the
  // stored ID; a supplied ID must always match exactly.
  const suppliedQuoteId = input.quoteId ?? payment.stellarQuoteId;
  if (suppliedQuoteId !== payment.stellarQuoteId) {
    throw new DomainError('The quote ID does not match this payment. Prepare the quote again before signing.', 409);
  }
  if (input.enforceExpiry !== false) {
    assertQuoteNotExpired({ expiresAt: payment.stellarQuoteExpiresAt }, now);
  }
  let quoted: string;
  let actual: string;
  try {
    quoted = normalizeStellarAmount(payment.stellarQuotedXlm);
    actual = normalizeStellarAmount(payment.amountAsset);
    if (payment.stellarActualXlm) {
      if (normalizeStellarAmount(payment.stellarActualXlm) !== quoted) {
        throw new DomainError('The submitted XLM amount does not match the quotation.', 409);
      }
    }
  } catch (error) {
    if (error instanceof DomainError && error.message.includes('submitted XLM')) throw error;
    throw new DomainError('The payment does not exactly match its quoted XLM amount.', 409);
  }
  if (actual !== quoted) throw new DomainError('The payment amount was modified after quotation.', 409);
  let expectedQuoted: string;
  try {
    expectedQuoted = convertNgNToXlm(payment.amountNGN, payment.stellarNgNPerXlm, created).amountXlm;
  } catch {
    throw new DomainError('The payment quotation is inconsistent. Prepare a new quote.', 409);
  }
  if (normalizeStellarAmount(expectedQuoted) !== quoted) {
    throw new DomainError('The payment NGN amount does not match its quotation.', 409);
  }
  const missingRequestBinding = payment.paymentType !== 'direct' && !payment.requestId;
  if (!payment.stellarSource || !payment.stellarDestination || !payment.planId || missingRequestBinding) {
    throw new DomainError('The quote is missing its exact consumer, provider, request, or plan binding.', 409);
  }
}

/** Ensure a persisted quote and its payment draft are the same transaction request. */
export function assertQuotePaymentMatches(quote: PaymentQuote, payment: Payment): void {
  const created = Date.parse(quote.createdAt);
  const expires = Date.parse(quote.expiresAt);
  if (!Number.isFinite(created) || !Number.isFinite(expires) || expires <= created) {
    throw new DomainError('The quotation has invalid timestamps.', 409);
  }
  const directMismatch = payment.paymentType === 'direct'
    ? quote.paymentType !== 'direct' || Boolean(quote.requestId)
    : quote.paymentType === 'direct';
  if (directMismatch || payment.stellarQuoteId !== quote.quoteId
    || payment.requestId !== quote.requestId || payment.planId !== quote.planId
    || payment.providerId !== quote.providerId || payment.consumerId !== quote.consumerId
    || payment.stellarSource !== quote.source || payment.stellarDestination !== quote.destination
    || payment.stellarQuoteCreatedAt !== quote.createdAt || payment.stellarQuoteExpiresAt !== quote.expiresAt
    || payment.amountNGN !== quote.amountNGN || payment.stellarNgNPerXlm !== quote.ngnPerXlm
    || normalizeStellarAmount(payment.stellarQuotedXlm || '') !== normalizeStellarAmount(quote.amountXlm)
    || normalizeStellarAmount(payment.amountAsset) !== normalizeStellarAmount(quote.amountXlm)) {
    throw new DomainError('The payment does not match the original quote, consumer, provider, or selected plan.', 409);
  }
}

export function quotePayload(quote: PaymentQuote) {
  return {
    quoteId: quote.quoteId,
    requestId: quote.requestId,
    paymentType: quote.paymentType ?? 'request',
    planId: quote.planId,
    planName: quote.planName,
    consumerId: quote.consumerId,
    providerId: quote.providerId,
    source: quote.source,
    destination: quote.destination,
    amountNGN: quote.amountNGN,
    ngnPerXlm: quote.ngnPerXlm,
    amountXlm: quote.amountXlm,
    quotedXlm: quote.amountXlm,
    networkFee: quote.networkFee,
    networkFeeStroops: quote.networkFeeStroops,
    createdAt: quote.createdAt,
    expiresAt: quote.expiresAt,
    demonstrationOnly: true,
  };
}
