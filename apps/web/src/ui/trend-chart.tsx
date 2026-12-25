import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { axisTicks, dateTicks } from './scale';

export interface TrendPoint {
  /** The day or week, as written under the axis. */
  label: string;
  /** Null leaves a gap, for an average without orders. */
  value: number | null;
  text: string;
  /** The matching day or week before. Null when there is nothing fair to compare with. */
  before: { label: string; value: number | null; text: string } | null;
  /** Problems that opened then. */
  issues?: string[];
}

/** Where a layer below the axis may draw. */
export interface Plot {
  x: (index: number) => number;
  left: number;
  base: number;
  small: boolean;
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

interface Props {
  /** Names the chart, such as "Daily sales". */
  name: string;
  points: TrendPoint[];
  axis: (value: number) => string;
  /** Height on wide screens. */
  height?: number;
  /** Room between the axis and its dates. */
  lane?: number;
  children?: (plot: Plot) => ReactNode;
}

export function TrendChart({ name, points, axis, height: tall = 312, lane = 0, children }: Props) {
  const [box, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const last = points.length - 1;
  const small = width < 520;
  const height = small ? 250 : tall;
  const ticks = axisTicks(
    Math.max(0, ...points.flatMap((point) => [point.value ?? 0, point.before?.value ?? 0])),
  );
  const top = ticks.at(-1) || 1;
  const left = Math.max(...ticks.map((tick) => axis(tick).length)) * 7.2 + 10;
  const right = 8;
  const plotTop = 12;
  const base = height - 35 - lane;
  const x = (i: number) =>
    last <= 0 ? (left + width - right) / 2 : left + ((width - left - right) * i) / last;
  const y = (value: number) => base - ((base - plotTop) * value) / top;

  /** Splits a line where values are missing. */
  const runs = (values: (number | null)[]) => {
    const result: { from: number; path: string; to: number }[] = [];
    values.forEach((value, i) => {
      if (value === null) return;
      const spot = `${x(i).toFixed(1)} ${y(value).toFixed(1)}`;
      const run = result.at(-1);
      if (run && run.to === i - 1) Object.assign(run, { path: `${run.path}L${spot}`, to: i });
      else result.push({ from: i, path: `M${spot}`, to: i });
    });
    return result;
  };
  const now = runs(points.map((point) => point.value));
  const before = runs(points.map((point) => point.before?.value ?? null));

  const index = active === null ? last : Math.min(active, last);
  const point = points[index];
  if (!point) return null;
  const describe = [
    `${point.label}: ${point.text}`,
    ...(point.before ? [`${point.before.label}: ${point.before.text}`] : []),
    ...(point.issues ?? []),
  ].join('. ');

  const follow = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - bounds.left - left) / (width - left - right);
    setActive(Math.min(last, Math.max(0, Math.round(ratio * last))));
  };
  const keys = (event: KeyboardEvent) => {
    const target = {
      ArrowLeft: index - 1,
      ArrowDown: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index + 1,
      PageDown: index - 7,
      PageUp: index + 7,
      Home: 0,
      End: last,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    setActive(Math.min(last, Math.max(0, target)));
  };

  const cursor = x(index);
  return (
    <div className="relative px-3.5 pb-3 sm:px-5" onPointerLeave={() => setActive(null)}>
      <div
        ref={box}
        role="slider"
        tabIndex={0}
        aria-label={`${name}. Use the arrow keys to read each value.`}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={index}
        aria-valuetext={`${describe}.`}
        className="rounded-md"
        onKeyDown={keys}
        onBlur={() => setActive(null)}
      >
        {width > 0 && (
          <svg
            width={width}
            height={height}
            className="block touch-pan-y overflow-visible text-xs tabular-nums"
            fill="none"
            onPointerMove={follow}
            onPointerDown={follow}
            aria-hidden
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <path
                  d={`M${left} ${y(tick)}H${width - right}`}
                  stroke={tick ? '#e6eaec' : 'var(--color-ink)'}
                  strokeWidth={tick ? 1 : 1.25}
                />
                <text x={left - 8} y={y(tick) + 4} textAnchor="end" fill="var(--color-muted)">
                  {axis(tick)}
                </text>
              </g>
            ))}
            {dateTicks(points.length, small ? 4 : 6).map((i) => (
              <g key={i}>
                <path d={`M${x(i)} ${base + lane}v4`} stroke="var(--color-field)" />
                <text
                  x={x(i)}
                  y={base + lane + 18}
                  fill="var(--color-muted)"
                  textAnchor={
                    last === 0 ? 'middle' : i === 0 ? 'start' : i === last ? 'end' : 'middle'
                  }
                >
                  {points[i]?.label}
                </text>
              </g>
            ))}
            {before.map((run) => (
              <path
                key={run.from}
                d={run.path}
                stroke="var(--color-series-prior)"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
            {now.map((run) => (
              <g key={run.from}>
                {run.to > run.from && (
                  <path
                    d={`${run.path}L${x(run.to)} ${base}L${x(run.from)} ${base}Z`}
                    fill="var(--color-series)"
                    opacity="0.08"
                  />
                )}
                <path
                  d={run.to > run.from ? run.path : `${run.path}h0.01`}
                  stroke="var(--color-series)"
                  strokeWidth={run.to > run.from ? 2.25 : 6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            ))}
            {children?.({ x, left, base, small })}
            {active !== null && (
              <path d={`M${cursor} ${plotTop}V${base}`} stroke="var(--color-muted)" />
            )}
            {point.value !== null && (
              <circle
                cx={cursor}
                cy={y(point.value)}
                r="4.5"
                fill="var(--color-series)"
                stroke="#fff"
                strokeWidth="2"
              />
            )}
          </svg>
        )}
      </div>
      {active !== null && (
        <div
          className="pointer-events-none absolute top-2 z-10 max-w-60 rounded-control bg-ink px-3 py-2 text-[12.5px] leading-relaxed text-white"
          style={cursor > width / 2 ? { right: width - cursor + 34 } : { left: cursor + 34 }}
        >
          <b className="font-semibold">{point.label}</b> {point.text}
          {point.before && (
            <span className="block">
              {point.before.label} {point.before.text}
            </span>
          )}
          {point.issues?.map((issue, i) => (
            <span key={issue} className={`block ${i ? '' : 'mt-1 border-t border-white/25 pt-1'}`}>
              {issue}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Names the two lines. The line before is only named when it is drawn. */
export function TrendLegend({ now, before }: { now: string; before: string | null }) {
  return (
    <p className="flex flex-wrap gap-x-4 text-[13px] text-muted">
      <span>
        <i className="mr-1.5 inline-block h-0.5 w-4 bg-series align-middle" />
        {now}
      </span>
      {before && (
        <span>
          <i className="mr-1.5 inline-block h-0.5 w-4 bg-series-prior align-middle" />
          {before}
        </span>
      )}
    </p>
  );
}
