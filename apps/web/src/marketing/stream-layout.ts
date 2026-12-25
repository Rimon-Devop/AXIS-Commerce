import type { TrackedRow } from '@axis/contracts';
import { clock, shortDay } from '../format';

/** Room one mark takes, in both directions. */
export const PITCH = 13;
const MAX_LEVELS = 9;

export interface Spot {
  row: TrackedRow;
  x: number;
  /** Steps away from the axis, so events of one moment pile up instead of hiding each other. */
  up: number | null;
  down: number | null;
}

/** Places each event on the time axis: browser copies above it, server copies below. */
export function layout(rows: TrackedRow[], x: (at: number) => number): Spot[] {
  const taken = { up: [] as number[], down: [] as number[] };
  const place = (side: 'up' | 'down', at: number) => {
    const ends = taken[side];
    let level = ends.findIndex((end) => at - end >= PITCH);
    if (level < 0) {
      // A full pile starts to overlap where the last mark is furthest back.
      level = ends.length < MAX_LEVELS ? ends.length : ends.indexOf(Math.min(...ends));
    }
    ends[level] = at;
    return level;
  };
  return [...rows].reverse().map((row) => {
    const at = x(Date.parse(row.at));
    return {
      row,
      x: at,
      up: row.browser ? place('up', at) : null,
      down: row.server ? place('down', at) : null,
    };
  });
}

/** Round local times to label, such as 16:10 or midnight for days. */
export function timeTicks(from: number, to: number, timeZone: string, limit: number) {
  const minutes = (to - from) / 60_000;
  const step =
    [10, 20, 30, 60, 120, 240, 360, 480, 720, 1440, 2880].find((n) => minutes / n <= limit) ?? 2880;
  const quarter = 600_000;
  const ticks: { at: number; label: string }[] = [];
  let days = 0;
  for (let at = Math.ceil(from / quarter) * quarter; at <= to; at += quarter) {
    const label = clock(at, timeZone);
    const [hour = 0, minute = 0] = label.split(':').map(Number);
    if ((hour * 60 + minute) % Math.min(step, 1440)) continue;
    if (step < 1440) ticks.push({ at, label });
    else if (days++ % (step / 1440) === 0) {
      const day = new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);
      ticks.push({ at, label: shortDay(day) });
    }
  }
  return ticks;
}
