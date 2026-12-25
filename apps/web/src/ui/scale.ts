/** Evenly spaced round axis values from zero to at least `max`. */
export function axisTicks(max: number, steps = 4): number[] {
  if (max <= 0) return [0];
  const rough = max / steps;
  const power = 10 ** Math.floor(Math.log10(rough));
  // Amounts and orders are whole numbers, so their steps are too.
  const step =
    ([1, 2, 2.5, 5, 10].find((n) => n * power >= rough && Number.isInteger(n * power)) ?? 10) *
    power;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => Math.round(i * step));
}

/** Indexes to label along the date axis, always including both ends. */
export function dateTicks(length: number, limit: number): number[] {
  if (length <= 1) return length === 1 ? [0] : [];
  const segments = Math.min(length - 1, Math.max(1, limit - 1));
  return Array.from({ length: segments + 1 }, (_, i) => Math.round((i * (length - 1)) / segments));
}
