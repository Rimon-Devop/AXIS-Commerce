import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { Summary } from '@axis/contracts';
import { count, dateTime, dayRange, money } from '../format';
import { Delta, Explain } from '../ui/figures';
import { Loading, Skeleton } from '../ui/states';

interface FigureProps {
  label: string;
  definition: string;
  value: string;
  /** Opens what was counted. */
  link?: string | undefined;
  note: ReactNode;
  lead?: boolean;
  /** Keeps the definition on screen for the last column. */
  alignEnd?: boolean;
}
function Figure({ label, definition, value, link, note, lead, alignEnd }: FigureProps) {
  return (
    <div
      className={
        lead
          ? 'col-span-3 border-b border-rule pb-3 sm:col-span-1 sm:border-b-0 sm:py-3.5 sm:pr-6'
          : 'border-rule py-3 max-sm:not-nth-2:border-l max-sm:not-nth-2:pl-3 sm:border-l sm:py-3.5 sm:pl-4 lg:pl-6'
      }
    >
      <dt className="flex items-center gap-0.5 text-xs whitespace-nowrap text-muted sm:text-[13.5px]">
        {label}
        <Explain term={label} alignEnd={alignEnd}>
          {definition}
        </Explain>
      </dt>
      <dd
        className={`font-display font-bold tracking-[-0.02em] ${
          lead
            ? 'text-[30px] leading-tight lg:text-[34px]'
            : 'text-[19px] sm:text-[22px] lg:text-[26px]'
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
      <dd className="mt-0.5 text-xs sm:text-[13px]">{note}</dd>
    </div>
  );
}

const STRIP =
  'grid grid-cols-3 border-y border-rule pt-3 sm:grid-cols-[1.35fr_1fr_1fr_1fr] sm:pt-0';

interface Props {
  summary: Summary;
  timezone: string;
  /** The lists behind the counts, for roles that see orders. */
  orders: { counted: string; open: string } | null;
}
export function Kpis({ summary, timezone, orders }: Props) {
  const { current, previous, change: delta, comparison, openFulfillment: open, currency } = summary;
  const against = dayRange(previous.period.from, previous.period.to, false);
  return (
    <dl className={STRIP}>
      <Figure
        lead
        label="Net merchandise sales"
        definition="Merchandise after discounts and returns, without shipping or tax. Drafts and cancelled orders are left out. Unpaid orders are included."
        value={money(current.netSalesMinor, currency)}
        note={<Delta ratio={delta.netSales} against={against} comparison={comparison} />}
      />
      <Figure
        label="Orders"
        definition="Confirmed and completed orders placed in the selected dates."
        value={count(current.orderCount)}
        link={current.orderCount ? orders?.counted : undefined}
        note={<Delta ratio={delta.orderCount} against={against} comparison={comparison} />}
      />
      <Figure
        label="Average order"
        definition="Net merchandise sales divided by the number of orders."
        value={
          current.averageOrderMinor === null ? '—' : money(current.averageOrderMinor, currency)
        }
        note={<Delta ratio={delta.averageOrder} against={against} comparison={comparison} />}
      />
      <Figure
        alignEnd
        label="To fulfill"
        definition={`Orders with items still to send. This is the position at ${dateTime(open.asOf, timezone)}, whatever dates are selected.`}
        value={count(open.count)}
        link={open.count ? orders?.open : undefined}
        note={
          <span className="text-muted">
            {open.lateCount ? `${count(open.lateCount)} over 48 hours` : 'None over 48 hours'}
          </span>
        }
      />
    </dl>
  );
}

export function KpisSkeleton() {
  return (
    <Loading label="Loading figures">
      <div className={STRIP}>
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className={`space-y-2.5 pr-5 pb-4 sm:py-4 ${i === 0 ? 'max-sm:col-span-3' : ''}`}
          >
            <Skeleton className="h-3.5 w-24 max-w-full" />
            <Skeleton className="h-7 w-32 max-w-full" />
            <Skeleton className="h-3 w-20 max-w-full" />
          </div>
        ))}
      </div>
    </Loading>
  );
}
