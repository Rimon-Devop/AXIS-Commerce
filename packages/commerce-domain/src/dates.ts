/** Calendar days are `YYYY-MM-DD` strings interpreted in a store's time zone. */
export type DayKey = string;

const DAY_MS = 86_400_000;
const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function toUtcMidnight(day: DayKey): number {
  const match = DAY_PATTERN.exec(day);
  if (!match) throw new RangeError(`Invalid day: ${day}`);
  const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (new Date(time).toISOString().slice(0, 10) !== day)
    throw new RangeError(`Invalid day: ${day}`);
  return time;
}

export function isDayKey(value: string): boolean {
  try {
    toUtcMidnight(value);
    return true;
  } catch {
    return false;
  }
}

export function addDays(day: DayKey, count: number): DayKey {
  return new Date(toUtcMidnight(day) + count * DAY_MS).toISOString().slice(0, 10);
}

/** Inclusive number of days between two calendar days. */
export function countDays(from: DayKey, to: DayKey): number {
  return Math.round((toUtcMidnight(to) - toUtcMidnight(from)) / DAY_MS) + 1;
}

export function listDays(from: DayKey, to: DayKey): DayKey[] {
  return Array.from({ length: Math.max(0, countDays(from, to)) }, (_, i) => addDays(from, i));
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function wallClock(instant: Date, timeZone: string): Record<string, string> {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  return Object.fromEntries(formatter.formatToParts(instant).map((p) => [p.type, p.value]));
}

export function dayInZone(instant: Date, timeZone: string): DayKey {
  const p = wallClock(instant, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

function offsetAt(time: number, timeZone: string): number {
  const p = wallClock(new Date(time), timeZone);
  const wall = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  return wall - Math.floor(time / 1000) * 1000;
}

/** The first instant of a calendar day in a zone, correct across clock changes. */
export function startOfDay(day: DayKey, timeZone: string): Date {
  const wall = toUtcMidnight(day);
  const candidates = [wall - DAY_MS, wall + DAY_MS]
    .map((probe) => wall - offsetAt(probe, timeZone))
    .sort((a, b) => a - b);
  const exact = candidates.find((time) => time + offsetAt(time, timeZone) === wall);
  // Midnight can be skipped by a clock change. The later candidate is then the first real instant.
  return new Date(exact ?? (candidates[1] as number));
}

/** Half-open UTC range `[start, end)` covering the inclusive days. */
export function utcRange(from: DayKey, to: DayKey, timeZone: string): { start: Date; end: Date } {
  if (countDays(from, to) < 1) throw new RangeError('from must not be after to');
  return { start: startOfDay(from, timeZone), end: startOfDay(addDays(to, 1), timeZone) };
}

/** The period of equal length immediately before the given one. */
export function previousPeriod(from: DayKey, to: DayKey): { from: DayKey; to: DayKey } {
  const length = countDays(from, to);
  return { from: addDays(from, -length), to: addDays(from, -1) };
}
