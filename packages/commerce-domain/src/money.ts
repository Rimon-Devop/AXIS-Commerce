/** Money is always an integer count of minor units plus an explicit currency. */
export const CURRENCIES = { USD: { exponent: 2 }, BDT: { exponent: 2 } } as const;
export type Currency = keyof typeof CURRENCIES;

export function assertMinor(value: number, label = 'amount'): number {
  if (!Number.isSafeInteger(value)) throw new RangeError(`${label} must be a safe integer`);
  return value;
}

export function sumMinor(values: readonly number[]): number {
  return values.reduce((total, value) => assertMinor(total + assertMinor(value)), 0);
}

/** Integer division, halves rounded away from zero. */
export function divideRound(numerator: number, denominator: number): number {
  assertMinor(numerator);
  assertMinor(denominator);
  if (denominator <= 0) throw new RangeError('denominator must be positive');
  const n = BigInt(numerator);
  const d = BigInt(denominator);
  const abs = n < 0n ? -n : n;
  const rounded = Number((abs * 2n + d) / (d * 2n));
  return n < 0n ? -rounded : rounded;
}

/** Percentages use basis points: 800 is 8%. */
export function applyBasisPoints(amount: number, basisPoints: number): number {
  return divideRound(assertMinor(amount * basisPoints), 10_000);
}

/**
 * Splits an order discount across lines in proportion to their amounts.
 * Leftover units go to the largest remainders, earlier lines first on a tie,
 * so the parts always add up to the discount exactly.
 */
export function allocateDiscount(discount: number, lineAmounts: readonly number[]): number[] {
  assertMinor(discount, 'discount');
  const total = sumMinor(lineAmounts);
  if (discount < 0 || lineAmounts.some((amount) => amount < 0)) {
    throw new RangeError('discount and line amounts must not be negative');
  }
  if (discount > total) throw new RangeError('discount exceeds merchandise');
  if (discount === 0) return lineAmounts.map(() => 0);

  const shares = lineAmounts.map((amount, index) => {
    const product = BigInt(discount) * BigInt(amount);
    return {
      index,
      base: Number(product / BigInt(total)),
      remainder: product % BigInt(total),
    };
  });
  let left = discount - sumMinor(shares.map((share) => share.base));
  const result = shares.map((share) => share.base);
  const byRemainder = [...shares].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  );
  for (const share of byRemainder) {
    if (left === 0) break;
    result[share.index] = share.base + 1;
    left -= 1;
  }
  return result;
}

export function formatMinor(amount: number, currency: Currency, locale = 'en-US'): string {
  const { exponent } = CURRENCIES[currency];
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(
    assertMinor(amount) / 10 ** exponent,
  );
}

/** Reads "24", "24.5" or "24.50". Returns null for anything else. */
export function parseMinor(text: string, currency: Currency): number | null {
  const { exponent } = CURRENCIES[currency];
  const match = /^(\d{1,9})(?:\.(\d+))?$/.exec(text.trim());
  const fraction = match?.[2] ?? '';
  if (!match || fraction.length > exponent) return null;
  return Number(match[1]) * 10 ** exponent + Number(fraction.padEnd(exponent, '0') || 0);
}
