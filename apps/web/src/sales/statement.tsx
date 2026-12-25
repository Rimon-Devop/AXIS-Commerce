import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { SalesSummary } from '@axis/contracts';
import { count, dayRange, money, plural, shortDay } from '../format';
import { Delta, Explain } from '../ui/figures';
import { Loading, Skeleton } from '../ui/states';

interface TermProps {
  label: string;
  definition: string;
  value: string;
  link?: string | null;
  note: ReactNode;
  /** Joins this figure to the one before it. */
  sign?: '−' | '=';
  lead?: boolean;
  /** Starts the second group of figures. */
  starts?: boolean;
  alignEnd?: boolean;
}
function Term({ label, definition, value, link, note, sign, lead, starts, alignEnd }: TermProps) {
  const result = sign === '=' ? 'max-sm:border-t max-sm:border-ink' : '';
  return (
    <div
      className={`relative max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:items-baseline max-sm:gap-x-3 max-sm:py-2 sm:py-3.5 sm:pr-1 ${result} ${
        starts
          ? 'border-rule max-sm:border-t sm:max-[1380px]:border-t min-[1380px]:border-l min-[1380px]:pl-6'
          : 'sm:max-[1380px]:nth-[n+5]:border-t sm:max-[1380px]:nth-[n+5]:border-rule'
      } ${sign ? 'sm:pl-7' : ''}`}
    >
      {sign && (
        <span
          aria-hidden
          className="absolute font-display text-muted max-sm:right-full max-sm:mr-0.5 max-sm:hidden sm:top-[38px] sm:left-0 sm:text-xl min-[1380px]:top-[40px] min-[1380px]:text-2xl"
        >
          {sign}
        </span>
      )}
      <dt className="flex items-center gap-0.5 whitespace-nowrap text-muted sm:text-[13.5px]">
        {sign && (
          <span aria-hidden className="mr-1 sm:hidden">
            {sign}
          </span>
        )}
        {label}
        <Explain term={label} alignEnd={alignEnd}>
          {definition}
        </Explain>
      </dt>
      <dd
        className={`font-display font-bold tracking-[-0.02em] ${
          lead
            ? 'text-2xl sm:text-[26px] min-[1380px]:text-[32px] min-[1380px]:leading-[1.2]'
            : 'text-lg sm:text-[22px] min-[1380px]:text-2xl min-[1380px]:leading-[1.6]'
        }`}
      >
        {link ? (
          <Link
            to={link}
            className="underline decoration-field decoration-1 underline-offset-[5px] hover:decoration-ink"
          >
            {value}
          </Link>
        ) : (
          value
        )}
      </dd>
      <dd className="col-span-2 text-xs sm:mt-0.5 sm:text-[13px]">{note}</dd>
    </div>
  );
}

const STRIP =
  'grid border-y border-rule sm:grid-cols-4 min-[1380px]:grid-cols-[1fr_1.1fr_1fr_1.3fr_1.05fr_0.95fr_0.95fr]';

/** The sum that leads to net sales, written as a sum. */
export function Statement({ summary, orders }: { summary: SalesSummary; orders: string | null }) {
  const { current, change, comparison, currency, previousPeriod } = summary;
  const against = dayRange(previousPeriod.from, previousPeriod.to, false);
  const compared = comparison.coverage === 'complete';
  const delta = (ratio: number | null, neutral = false) =>
    compared && <Delta ratio={ratio} against={against} comparison={comparison} neutral={neutral} />;
  return (
    <div>
      <dl className={STRIP}>
        <Term
          label="Gross sales"
          definition="Merchandise at the price it was sold at, before discounts. Without shipping or tax."
          value={money(current.grossMinor, currency)}
          note={delta(change.gross)}
        />
        <Term
          sign="−"
          label="Discounts"
          definition="Discounts given on merchandise."
          value={money(current.discountMinor, currency)}
          note={delta(change.discount, true)}
        />
        <Term
          sign="−"
          label="Returns"
          definition="Goods given back in completed returns, after their discount. They count on the day of the original order."
          value={money(current.returnedMinor, currency)}
          note={delta(change.returned, true)}
        />
        <Term
          sign="="
          lead
          alignEnd
          label="Net sales"
          definition="Gross sales minus discounts and returns. Without shipping or tax."
          value={money(current.netMinor, currency)}
          note={delta(change.net)}
        />
        <Term
          starts
          label="Orders"
          definition="Confirmed and completed orders placed in these dates, paid or not. Drafts and cancelled orders are left out."
          value={count(current.orderCount)}
          link={current.orderCount ? orders : null}
          note={delta(change.orderCount)}
        />
        <Term
          label="Units"
          definition="Pieces sold in those orders. Pieces cancelled before sending are left out, returned ones stay."
          value={count(current.units)}
          note={delta(change.units)}
        />
        <Term
          alignEnd
          label="Average order"
          definition="Net sales divided by the number of orders."
          value={
            current.averageOrderMinor === null ? '—' : money(current.averageOrderMinor, currency)
          }
          note={delta(change.averageOrder)}
        />
      </dl>
      {!compared && (
        <p className="mt-2 text-[13px] text-muted">
          No comparison with {against}
          {comparison.recordsFrom && `, records start ${shortDay(comparison.recordsFrom)}`}.
        </p>
      )}
    </div>
  );
}

export function StatementSkeleton() {
  return (
    <Loading label="Loading figures">
      <div className={STRIP}>
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <div key={i} className="space-y-2.5 py-3 pr-5 sm:py-4">
            <Skeleton className="h-3.5 w-24 max-w-full" />
            <Skeleton className="h-7 w-32 max-w-full max-sm:hidden" />
          </div>
        ))}
      </div>
    </Loading>
  );
}

interface TotalsProps {
  summary: SalesSummary;
  /** Null for roles that cannot open orders. */
  orders: ((filters: Record<string, string>) => string) | null;
}
/** What customers owe on top of net sales, and what the figures leave out. */
export function OrderTotals({ summary, orders }: TotalsProps) {
  const { current, currency, leftOut } = summary;
  const line = (label: ReactNode, minor: number, strong = false) => (
    <div
      className={`flex justify-between gap-3 py-1.5 ${strong ? 'mt-1 border-t border-ink pt-2.5 font-semibold' : ''}`}
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">{money(minor, currency)}</dd>
    </div>
  );
  const linked = (text: string, filters: Record<string, string>, any: number) =>
    orders && any > 0 ? (
      <Link to={orders(filters)} className="link inline-flex items-center max-sm:min-h-11">
        {text}
      </Link>
    ) : (
      text
    );
  return (
    <div className="px-4 pb-4 sm:px-5">
      <dl>
        {line('Net sales', current.netMinor)}
        {current.returnedMinor > 0 && line('Returned goods', current.returnedMinor)}
        {line('Shipping', current.shippingMinor)}
        {line('Tax', current.taxMinor)}
        {line('Order total', current.totalMinor, true)}
      </dl>
      <ul className="mt-3 space-y-1.5 border-t border-line pt-3 text-[13px] text-muted">
        <li>
          {linked(
            plural(current.unpaidCount, 'order'),
            { status: 'sales', payment: 'unpaid' },
            current.unpaidCount,
          )}{' '}
          awaiting payment, {money(current.unpaidMinor, currency)} of this total
        </li>
        <li>
          Left out:{' '}
          {linked(
            plural(leftOut.cancelled, 'cancelled order'),
            { status: 'cancelled' },
            leftOut.cancelled,
          )}{' '}
          and {linked(plural(leftOut.drafts, 'draft'), { status: 'draft' }, leftOut.drafts)}
        </li>
      </ul>
    </div>
  );
}
