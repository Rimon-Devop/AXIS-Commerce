import { Link } from 'react-router';
import { countDays } from '@axis/commerce-domain';
import type { SalesPoint, SalesTrend } from '@axis/contracts';
import { count, dayRange, money, moneyAxis, plural } from '../format';
import { TrendChart } from '../ui/trend-chart';

export const MEASURES = [
  { value: 'net', label: 'Net sales' },
  { value: 'orders', label: 'Orders' },
  { value: 'average', label: 'Average order' },
] as const;
export type Measure = (typeof MEASURES)[number]['value'];
export type Grouping = 'day' | 'week';

const VALUE: Record<Measure, (point: SalesPoint) => number | null> = {
  net: (point) => point.netMinor,
  orders: (point) => point.orderCount,
  average: (point) => point.averageOrderMinor,
};
const label = (point: SalesPoint) => dayRange(point.from, point.to, false);

interface Props {
  trend: SalesTrend;
  measure: Measure;
  group: Grouping;
}
export function SalesTrendChart({ trend, measure, group }: Props) {
  const { currency, comparison } = trend;
  const value = VALUE[measure];
  const text = (point: SalesPoint) => {
    const orders = plural(point.orderCount, 'order');
    if (measure === 'orders') return orders;
    const amount = value(point);
    return amount === null
      ? 'no orders'
      : `${money(amount, currency)}${measure === 'average' ? ' average' : ''}, ${orders}`;
  };
  const last = trend.current.at(-1);
  const days = last ? countDays(last.from, last.to) : 0;
  const name = MEASURES.find((item) => item.value === measure)?.label ?? '';
  return (
    <>
      <TrendChart
        name={`${name} per ${group}`}
        height={340}
        axis={measure === 'orders' ? count : (amount) => moneyAxis(amount, currency)}
        points={trend.current.map((point, index) => {
          const before = comparison.coverage === 'complete' ? trend.previous[index] : undefined;
          return {
            label: label(point),
            value: value(point),
            text: text(point),
            before: before
              ? { label: label(before), value: value(before), text: text(before) }
              : null,
          };
        })}
      />
      {group === 'week' && days < 7 && (
        <p className="px-4 pb-4 text-[13px] text-muted sm:px-5">
          The last point, {label(last as SalesPoint)}, covers only {plural(days, 'day')}.
        </p>
      )}
    </>
  );
}

/** The same figures to read, copy and follow to the orders of each day. */
export function SalesTrendTable({
  trend,
  group,
  orders,
}: Omit<Props, 'measure'> & {
  orders: ((period: { from: string; to: string }) => string) | null;
}) {
  const { currency, comparison } = trend;
  const compared = comparison.coverage === 'complete';
  return (
    <div
      className="max-h-[375px] overflow-auto pb-2"
      tabIndex={0}
      role="group"
      aria-label="Sales table"
    >
      <table className="grid-table tabular-nums">
        <thead className="sticky top-0 bg-panel">
          <tr>
            <th scope="col">{group === 'day' ? 'Day' : 'Days'}</th>
            <th scope="col" className="num">
              Orders
            </th>
            <th scope="col" className="num max-sm:hidden">
              Average order
            </th>
            <th scope="col" className="num">
              Net sales
            </th>
            {compared && (
              <th scope="col" className="num">
                <span className="sm:hidden">Before</span>
                <span className="max-sm:hidden">Previous period</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {trend.current.map((point, index) => (
            <tr key={point.from}>
              <th scope="row" className="font-normal whitespace-nowrap">
                {orders && point.orderCount > 0 ? (
                  <Link
                    to={orders(point)}
                    className="link inline-flex items-center max-sm:min-h-11"
                  >
                    {label(point)}
                  </Link>
                ) : (
                  label(point)
                )}
              </th>
              <td className="num">{count(point.orderCount)}</td>
              <td className="num max-sm:hidden">
                {point.averageOrderMinor === null ? '–' : money(point.averageOrderMinor, currency)}
              </td>
              <td className="num">{money(point.netMinor, currency)}</td>
              {compared && (
                <td className="num text-muted">
                  {money(trend.previous[index]?.netMinor ?? 0, currency)}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
