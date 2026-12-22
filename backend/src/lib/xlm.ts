import { DomainError } from './errors.js';

export const STELLAR_NATIVE_DECIMALS = 7;
export const STELLAR_UNITS_PER_XLM = 10_000_000n;
export const STELLAR_MAX_UNITS = 9_223_372_036_854_775_807n;

/** Normalize a native Stellar amount without converting it to a JS number. */
export function normalizeStellarAmount(value: string): string {
  if (!/^\d+(\.\d{1,7})?$/.test(value)) {
    throw new DomainError('Enter a positive Stellar amount with at most seven decimal places.', 400);
  }
  const [whole, fraction = ''] = value.split('.');
  const normalizedWhole = whole.replace(/^0+/, '') || '0';
  const normalizedFraction = fraction.padEnd(STELLAR_NATIVE_DECIMALS, '0');
  const units = BigInt(normalizedWhole + normalizedFraction);
  if (units <= 0n || units > STELLAR_MAX_UNITS) {
    throw new DomainError('Enter a positive Stellar amount within the network limit.', 400);
  }
  return `${normalizedWhole}.${normalizedFraction}`;
}

/** Format an integer number of stroops as an exact seven-decimal XLM amount. */
export function formatStellarUnits(value: bigint | string | number): string {
  let units: bigint;
  try {
    if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new Error('unsafe integer');
    units = BigInt(value);
  } catch {
    throw new DomainError('The Stellar fee is not a valid integer number of stroops.', 500);
  }
  if (units < 0n || units > STELLAR_MAX_UNITS) throw new DomainError('The Stellar fee is outside the network limit.', 500);
  const digits = units.toString().padStart(STELLAR_NATIVE_DECIMALS + 1, '0');
  return `${digits.slice(0, -STELLAR_NATIVE_DECIMALS)}.${digits.slice(-STELLAR_NATIVE_DECIMALS)}`;
}

/** Parse an exact decimal XLM amount into integer stroops. */
export function stellarAmountToUnits(value: string): bigint {
  const normalized = normalizeStellarAmount(value);
  const [whole, fraction] = normalized.split('.');
  return BigInt(whole + fraction);
}
