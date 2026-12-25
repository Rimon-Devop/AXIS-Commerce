import { assertMinor, CURRENCIES, type Currency } from './money';

/**
 * Spreadsheets run cells that start like a formula, also after spaces or
 * control characters. A leading apostrophe makes them plain text.
 */
export const FORMULA = /^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]/u;

/** One text cell. Quoted when it has to be, never run as a formula. */
export function csvText(value: string): string {
  const safe = FORMULA.test(value) || /^[\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) || safe !== safe.trim() ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** 1234.50, without a symbol or separators, so a spreadsheet can add it up. */
export function csvMoney(minor: number, currency: Currency): string {
  const { exponent } = CURRENCIES[currency];
  const digits = String(Math.abs(assertMinor(minor))).padStart(exponent + 1, '0');
  const whole = digits.slice(0, digits.length - exponent);
  return `${minor < 0 ? '-' : ''}${whole}${exponent ? `.${digits.slice(-exponent)}` : ''}`;
}

/** A longer report is refused, never cut short. */
export const MAX_EXPORT_ROWS = 10_000;

/** Lines end as RFC 4180 asks. The byte order mark tells Excel that this is UTF-8. */
export const csvFile = (lines: string[][]) =>
  `\uFEFF${lines.map((cells) => `${cells.join(',')}\r\n`).join('')}`;
