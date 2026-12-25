import type { AttentionItem, Series } from '@axis/contracts';
import { money, moneyAxis, plural, shortDay } from '../format';
import { describeAttention } from './attention-text';
import { TrendChart } from '../ui/trend-chart';

const PIN = {
  critical: 'var(--color-negative)',
  warning: '#b07a1a',
  info: 'var(--color-info)',
} as const;
const RANK = { critical: 0, warning: 1, info: 2 } as const;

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
  const { current, previous, currency, comparison } = series;
  const pins = groupPins(series, issues);
  const text = (point: Series['current'][number]) =>
    `${money(point.netSalesMinor, currency)}, ${plural(point.orderCount, 'order')}`;
  const points = current.map((point, index) => {
    const before = comparison.coverage === 'complete' ? previous[index] : undefined;
    return {
      label: shortDay(point.day),
      value: point.netSalesMinor,
      text: text(point),
      before: before
        ? { label: shortDay(before.day), value: before.netSalesMinor, text: text(before) }
        : null,
      issues:
        pins
          .find((pin) => pin.index === index)
          ?.items.map((item) => describeAttention(item).title) ?? [],
    };
  });
  return (
    <TrendChart
      name="Daily sales"
      points={points}
      axis={(value) => moneyAxis(value, currency)}
      lane={29}
    >
      {({ x, left, base, small }) => (
        <>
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
        </>
      )}
    </TrendChart>
  );
}

export function SalesTable({ series }: { series: Series }) {
  const { current, previous, currency, comparison } = series;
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
                {comparison.coverage === 'complete'
                  ? money(previous[i]?.netSalesMinor ?? 0, currency)
                  : '–'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
