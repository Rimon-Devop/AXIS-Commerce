import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { AttentionItem, Series } from '@axis/contracts';
import { money, moneyAxis, plural, shortDay } from '../format';
import { describeAttention } from './attention-text';
import { axisTicks, dateTicks } from './scale';

const PIN = {
  critical: 'var(--color-negative)',
  warning: '#b07a1a',
  info: 'var(--color-info)',
} as const;
const RANK = { critical: 0, warning: 1, info: 2 } as const;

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

/** Shape repeats what colour says: square critical, diamond warning, circle info. */
function pinShape(severity: AttentionItem['severity'], x: number, y: number, r: number): string {
  const half = r * 0.8;
  if (severity === 'critical')
    return `M${x - half} ${y - half}h${half * 2}v${half * 2}h${-half * 2}Z`;
  if (severity === 'warning') return `M${x} ${y - r}l${r} ${r}l${-r} ${r}l${-r} ${-r}Z`;
  return `M${x - half} ${y}a${half} ${half} 0 1 0 ${half * 2} 0a${half} ${half} 0 1 0 ${-half * 2} 0Z`;
}

interface Pin {
  index: number;
  items: AttentionItem[];
  severity: AttentionItem['severity'];
}

/** One pin per day, coloured by its most serious issue. */
function groupPins(series: Series, issues: AttentionItem[]): Pin[] {
  return series.current.flatMap(({ day }, index) => {
    const items = issues.filter((issue) => issue.openedDay === day);
    const worst = [...items].sort((a, b) => RANK[a.severity] - RANK[b.severity])[0];
    return worst ? [{ index, items, severity: worst.severity }] : [];
  });
}

export function SalesChart({ series, issues }: { series: Series; issues: AttentionItem[] }) {
  const [box, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const { current, previous, currency } = series;
  const last = current.length - 1;

  const small = width < 520;
  const height = small ? 250 : 312;
  const ticks = axisTicks(
    Math.max(...current.map((p) => p.netSalesMinor), ...previous.map((p) => p.netSalesMinor)),
  );
  const top = ticks.at(-1) || 1;
  const left = Math.max(...ticks.map((tick) => moneyAxis(tick, currency).length)) * 7.2 + 10;
  const right = 8;
  const plotTop = 12;
  const base = height - 64;
  const x = (i: number) =>
    last <= 0 ? (left + width - right) / 2 : left + ((width - left - right) * i) / last;
  const y = (value: number) => base - ((base - plotTop) * value) / top;
  const line = (points: Series['current']) =>
    points
      .map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.netSalesMinor).toFixed(1)}`)
      .join('');
  const pins = groupPins(series, issues);

  const index = active === null ? last : Math.min(active, last);
  const now = current[index];
  const before = previous[index];
  if (!now || !before) return null;
  const pinned = pins.find((pin) => pin.index === index);
  const describe = `${shortDay(now.day)}: ${money(now.netSalesMinor, currency)} from ${plural(now.orderCount, 'order')}. ${shortDay(before.day)}: ${money(before.netSalesMinor, currency)}.${pinned ? ` ${pinned.items.map((item) => describeAttention(item).title).join('. ')}.` : ''}`;

  const point = (event: PointerEvent<SVGSVGElement>) => {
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
        aria-label="Daily sales. Use the arrow keys to read each day."
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={index}
        aria-valuetext={describe}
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
            onPointerMove={point}
            onPointerDown={point}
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
                  {moneyAxis(tick, currency)}
                </text>
              </g>
            ))}
            {dateTicks(current.length, small ? 4 : 6).map((i) => (
              <g key={i}>
                <path d={`M${x(i)} ${base + 29}v4`} stroke="var(--color-field)" />
                <text
                  x={x(i)}
                  y={base + 47}
                  fill="var(--color-muted)"
                  textAnchor={
                    last === 0 ? 'middle' : i === 0 ? 'start' : i === last ? 'end' : 'middle'
                  }
                >
                  {shortDay(current[i]?.day ?? now.day)}
                </text>
              </g>
            ))}
            <path
              d={line(previous)}
              stroke="var(--color-series-prior)"
              strokeWidth="1.75"
              strokeLinejoin="round"
            />
            {last > 0 && (
              <path
                d={`${line(current)}L${x(last)} ${base}L${x(0)} ${base}Z`}
                fill="var(--color-series)"
                opacity="0.08"
              />
            )}
            <path
              d={line(current)}
              stroke="var(--color-series)"
              strokeWidth="2.25"
              strokeLinejoin="round"
            />
            <text x={left + 6} y={base + 22} fill="var(--color-muted)">
              {pins.length ? 'Issues opened' : 'No open issues from these dates'}
            </text>
            {pins.map((pin) => (
              <g key={pin.index}>
                <path
                  d={`M${x(pin.index)} ${base}v12`}
                  stroke={PIN[pin.severity]}
                  strokeWidth="1.5"
                />
                <path
                  d={pinShape(pin.severity, x(pin.index), base + 18, small ? 4.5 : 6.5)}
                  fill={PIN[pin.severity]}
                  stroke="#fff"
                  strokeWidth="1.5"
                />
              </g>
            ))}
            {active !== null && (
              <path d={`M${cursor} ${plotTop}V${base}`} stroke="var(--color-muted)" />
            )}
            <circle
              cx={cursor}
              cy={y(now.netSalesMinor)}
              r="4.5"
              fill="var(--color-series)"
              stroke="#fff"
              strokeWidth="2"
            />
          </svg>
        )}
      </div>
      {active !== null && (
        <div
          className="pointer-events-none absolute top-2 z-10 max-w-60 rounded-control bg-ink px-3 py-2 text-[12.5px] leading-relaxed text-white"
          style={cursor > width / 2 ? { right: width - cursor + 34 } : { left: cursor + 34 }}
        >
          <b className="font-semibold">{shortDay(now.day)}</b> {money(now.netSalesMinor, currency)},{' '}
          {plural(now.orderCount, 'order')}
          <br />
          {shortDay(before.day)} {money(before.netSalesMinor, currency)},{' '}
          {plural(before.orderCount, 'order')}
          {pinned?.items.map((item) => (
            <span
              key={item.kind}
              className="block border-t border-white/25 first-of-type:mt-1 first-of-type:pt-1"
            >
              {describeAttention(item).title}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function SalesTable({ series }: { series: Series }) {
  const { current, previous, currency } = series;
  return (
    <div
      className="max-h-[312px] overflow-auto pb-2"
      tabIndex={0}
      role="group"
      aria-label="Daily sales table"
    >
      <table className="w-full tabular-nums">
        <thead className="sticky top-0 bg-panel text-left text-[12.5px] text-muted">
          <tr className="[&>th]:border-b [&>th]:border-line [&>th]:px-3 [&>th]:py-2 [&>th]:font-medium [&>th:first-child]:pl-5 [&>th:last-child]:pr-5">
            <th scope="col">Day</th>
            <th scope="col" className="text-right">
              Orders
            </th>
            <th scope="col" className="text-right">
              Net sales
            </th>
            <th scope="col" className="text-right">
              Previous period
            </th>
          </tr>
        </thead>
        <tbody>
          {current.map((point, i) => (
            <tr
              key={point.day}
              className="[&>*]:border-b [&>*]:border-line/60 [&>*]:px-3 [&>*]:py-2 [&>*:first-child]:pl-5 [&>*:last-child]:pr-5"
            >
              <th scope="row" className="text-left font-normal">
                {shortDay(point.day)}
              </th>
              <td className="text-right">{point.orderCount}</td>
              <td className="text-right">{money(point.netSalesMinor, currency)}</td>
              <td className="text-right text-muted">
                {money(previous[i]?.netSalesMinor ?? 0, currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
