import { useState, type PointerEvent } from 'react';
import type { DeliveryState, Provider } from '@axis/commerce-domain';
import type { Diagnostics } from '@axis/contracts';
import { clock, count, dateTime, plural } from '../format';
import { useWidth } from '../ui/use-width';
import { Mark, resultText } from './result';
import { layout, PITCH, timeTicks } from './stream-layout';

const LEGEND: [DeliveryState, string][] = [
  ['delivered', 'Delivered'],
  ['blocked', 'Blocked'],
  ['failed', 'Failed'],
  ['queued', 'Waiting'],
];

export function StreamLegend({ data }: { data: Diagnostics }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
      {LEGEND.map(([state, label]) => (
        <li key={state} className="flex items-center gap-1.5">
          <svg width="14" height="14" aria-hidden>
            <Mark state={state} x={7} y={7} />
          </svg>
          {label} <span className="text-ink tabular-nums">{count(data.states[state])}</span>
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <span aria-hidden className="h-0.5 w-4 bg-ink" />
        One event, two arrivals
      </li>
    </ul>
  );
}

interface Props {
  data: Diagnostics;
  provider: Provider;
  timezone: string;
  selected: string | undefined;
  onSelect: (id: string) => void;
}
/**
 * The signature of this module: what the browser reported above the axis, what the
 * server knew below it. The list under it holds the same events for the keyboard.
 */
export function Stream({ data, provider, timezone, selected, onSelect }: Props) {
  const [box, width] = useWidth();
  const [near, setNear] = useState<string | null>(null);
  const [from, to] = [Date.parse(data.from), Date.parse(data.to)];
  const small = width < 520;
  const left = small ? 8 : 74;
  const right = 10;
  const x = (at: number) => left + ((width - left - right) * (at - from)) / (to - from);
  const spots = layout(data.stream, x);
  const levels = (side: 'up' | 'down') => Math.max(1, ...spots.map((s) => (s[side] ?? 0) + 1));
  const first = 26;
  const above = first + (levels('up') - 1) * PITCH;
  const below = first + (levels('down') - 1) * PITCH;
  const axis = above + 24;
  const height = axis + below + 38;
  const upY = (level: number) => axis - first - level * PITCH;
  const downY = (level: number) => axis + first + level * PITCH;

  const nearest = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const [px, py] = [event.clientX - bounds.left, event.clientY - bounds.top];
    let best: { id: string; distance: number } | null = null;
    for (const spot of spots) {
      const ys = [spot.up !== null && upY(spot.up), spot.down !== null && downY(spot.down)];
      for (const y of ys) {
        if (y === false) continue;
        const distance = Math.hypot(spot.x - px, y - py);
        if (distance <= 28 && (!best || distance < best.distance))
          best = { id: spot.row.id, distance };
      }
    }
    return best?.id ?? null;
  };
  const point = spots.find((spot) => spot.row.id === near);
  const marked = spots.filter(({ row }) => row.id === near || row.id === selected);
  const hidden = data.events - data.stream.length;

  return (
    <div className="relative px-4 pb-3 sm:px-5" onPointerLeave={() => setNear(null)}>
      <p className="sr-only">
        {plural(data.events, 'event')} from {plural(data.arrivals.browser, 'browser arrival')} and{' '}
        {plural(data.arrivals.server, 'server arrival')}. The list below holds each one.
      </p>
      <div ref={box} aria-hidden>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            className={`block touch-pan-y overflow-visible text-xs tabular-nums ${near ? 'cursor-pointer' : ''}`}
            fill="none"
            onPointerMove={(event) => setNear(nearest(event))}
            onClick={(event) => {
              const id = nearest(event as unknown as PointerEvent<SVGSVGElement>);
              if (id) onSelect(id);
            }}
          >
            {!small && (
              <g fill="var(--color-muted)" fontSize="12.5">
                <text y={upY(0) + 4}>Browser</text>
                <text y={downY(0) + 4}>Server</text>
              </g>
            )}
            {marked.map(({ row, x: at, up, down }) => {
              // Joined arrivals share one band. A single one is marked on its own.
              const top = up === null ? downY(down ?? 0) : upY(up);
              const bottom = down === null ? upY(up ?? 0) : downY(down);
              return (
                <rect
                  key={row.id}
                  x={at - 9}
                  y={top - 9}
                  width="18"
                  height={bottom - top + 18}
                  rx="5"
                  fill="var(--color-brand-tint)"
                  stroke="var(--color-brand)"
                />
              );
            })}
            {timeTicks(from, to, timezone, small ? 4 : 7).map(({ at, label }) => (
              <g key={at}>
                <path d={`M${x(at)} ${axis - 3.5}v7`} stroke="var(--color-ink)" />
                <text
                  x={x(at)}
                  y={height - 6}
                  fill="var(--color-muted)"
                  textAnchor={
                    x(at) < left + 18 ? 'start' : x(at) > width - right - 18 ? 'end' : 'middle'
                  }
                >
                  {label}
                </text>
              </g>
            ))}
            {spots.map(({ row, x: at, up, down }) => {
              const joined = up !== null && down !== null;
              return (
                <path
                  key={row.id}
                  d={`M${at} ${up === null ? axis : upY(up)}V${down === null ? axis : downY(down)}`}
                  stroke={joined ? 'var(--color-ink)' : 'var(--color-rule)'}
                  strokeWidth={joined ? 1.75 : 1}
                />
              );
            })}
            <path
              d={`M${left} ${axis}H${width - right}`}
              stroke="var(--color-ink)"
              strokeWidth="1.25"
            />
            {spots.map(({ row, x: at, up, down }) => (
              <g key={row.id} stroke="var(--color-panel)" strokeWidth="1.5">
                {up !== null && <Mark state={row.state} x={at} y={upY(up)} />}
                {down !== null && <Mark state={row.state} x={at} y={downY(down)} />}
              </g>
            ))}
            {small && (
              <g fill="var(--color-muted)" fontSize="12.5">
                <text x={0} y={10}>
                  Browser above, server below
                </text>
              </g>
            )}
          </svg>
        )}
      </div>
      {point && (
        <div
          className="pointer-events-none absolute top-1 z-10 max-w-60 rounded-control bg-ink px-3 py-2 text-[12.5px] leading-relaxed text-white"
          style={point.x > width / 2 ? { right: width - point.x + 40 } : { left: point.x + 40 }}
        >
          <b className="font-semibold">{point.row.name}</b>{' '}
          {to - from > 86_400_000
            ? dateTime(point.row.at, timezone)
            : clock(point.row.at, timezone, true)}
          <span className="block">{resultText(point.row, provider)}</span>
          {point.row.test && <span className="block">Test from AXIS</span>}
        </div>
      )}
      {!data.events && (
        <p className="text-muted">Nothing arrived in this time. Choose a longer window.</p>
      )}
      {hidden > 0 && (
        <p className="text-[13px] text-muted">
          The newest {count(data.stream.length)} of {count(data.events)} events are drawn.
        </p>
      )}
    </div>
  );
}
