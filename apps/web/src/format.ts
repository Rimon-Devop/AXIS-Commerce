import { CURRENCIES, type Currency } from '@axis/commerce-domain';

export function money(minor: number, currency: Currency): string {
  const { exponent } = CURRENCIES[currency];
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
  })
    .format(minor / 10 ** exponent)
    .replace('-', '−');
}

/** Whole units for chart axes, such as $800 or $12K. */
export function moneyAxis(minor: number, currency: Currency): string {
  const value = minor / 10 ** CURRENCIES[currency].exponent;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    maximumFractionDigits: value >= 10_000 ? 1 : 0,
    notation: value >= 10_000 ? 'compact' : 'standard',
  }).format(value);
}

export const count = (value: number) => value.toLocaleString('en-US');

export function change(ratio: number): string {
  const percent = Math.abs(ratio * 100).toFixed(1);
  if (percent === '0.0') return '0.0%';
  return `${ratio > 0 ? '+' : '−'}${percent}%`;
}

/** 37.2%, for a part of a whole. */
export const percent = (ratio: number) => `${(ratio * 100).toFixed(1)}%`;

const dayFormat = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' });
  return (day: string) => format.format(new Date(`${day}T00:00:00Z`));
};
/** 30 Nov */
export const shortDay = dayFormat({ day: 'numeric', month: 'short' });
/** 30 Nov 2026 */
export const fullDay = dayFormat({ day: 'numeric', month: 'short', year: 'numeric' });

/** 1–30 Nov 2026, 28 Oct – 3 Nov 2026, or a single day. */
export function dayRange(from: string, to: string, withYear = true): string {
  const end = withYear ? fullDay(to) : shortDay(to);
  if (from === to) return end;
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))}–${end}`;
  const start = withYear && from.slice(0, 4) !== to.slice(0, 4) ? fullDay(from) : shortDay(from);
  return `${start} – ${end}`;
}

export function dateTime(instant: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(new Date(instant));
}

/** 16:42, or 16:42:05 with seconds. */
export const clock = (instant: string | number, timeZone: string, seconds = false) =>
  new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
    timeZone,
  }).format(new Date(instant));

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${count(n)} ${n === 1 ? one : many}`;

/** +3 or −3, with a real minus sign. */
export const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${count(Math.abs(n))}`;
