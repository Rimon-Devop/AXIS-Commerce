import { Info } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Comparison, Summary } from '@axis/contracts';
import { change, count, dateTime, dayRange, money, shortDay } from '../format';
import { Popup } from '../ui/popup';
import { Loading, Skeleton } from '../ui/states';

interface DeltaProps {
  ratio: number | null;
  against: string;
  comparison: Comparison;
}
/** Says why there is nothing to compare with, instead of showing a misleading change. */
export function Delta({ ratio, against, comparison }: DeltaProps) {
  if (comparison.coverage !== 'complete') {
    return (
      <span className="text-muted">
        No comparison
        {comparison.recordsFrom && `, records start ${shortDay(comparison.recordsFrom)}`}
      </span>
    );
  }
  if (ratio === null) return <span className="text-muted">None in {against}</span>;
  const tone = ratio > 0 ? 'text-positive' : ratio < 0 ? 'text-negative' : '';
  return (
    <span className="text-muted">
      <span className={`font-semibold ${tone}`}>{change(ratio)}</span>{' '}
      <span className="sr-only sm:not-sr-only">vs {against}</span>
    </span>
  );
}

interface FigureProps {
  label: string;
  definition: string;
  value: string;
  note: ReactNode;
  lead?: boolean;
  /** Keeps the definition on screen for the last column. */
  alignEnd?: boolean;
}
function Figure({ label, definition, value, note, lead, alignEnd }: FigureProps) {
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
        <Popup
          label={`${label} explained`}
          triggerLabel={`What ${label.toLowerCase()} means`}
          trigger={<Info size={14} aria-hidden />}
          triggerClass="grid size-6 place-items-center rounded-full hover:text-ink"
          panelClass={`w-60 p-3 text-[13px] whitespace-normal ${alignEnd ? 'right-0' : 'left-0 max-sm:-left-16'}`}
        >
          {() => definition}
        </Popup>
      </dt>
      <dd
        className={`font-display font-bold tracking-[-0.02em] ${
          lead
            ? 'text-[30px] leading-tight lg:text-[34px]'
            : 'text-[19px] sm:text-[22px] lg:text-[26px]'
        }`}
      >
        {value}
      </dd>
      <dd className="mt-0.5 text-xs sm:text-[13px]">{note}</dd>
    </div>
  );
}

const STRIP =
  'grid grid-cols-3 border-y border-rule pt-3 sm:grid-cols-[1.35fr_1fr_1fr_1fr] sm:pt-0';

export function Kpis({ summary, timezone }: { summary: Summary; timezone: string }) {
  const { current, previous, change: delta, comparison, openFulfillment: open, currency } = summary;
  const against = dayRange(previous.period.from, previous.period.to, false);
  return (
    <dl className={STRIP}>
      <Figure
        lead
        label="Net merchandise sales"
        definition="Merchandise after discounts, without shipping or tax. Drafts and cancelled orders are left out. Unpaid orders are included."
        value={money(current.netSalesMinor, currency)}
        note={<Delta ratio={delta.netSales} against={against} comparison={comparison} />}
      />
      <Figure
        label="Orders"
        definition="Confirmed and completed orders placed in the selected dates."
        value={count(current.orderCount)}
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
