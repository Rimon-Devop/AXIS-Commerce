import {
  CircleAlert,
  Clock,
  CreditCard,
  RefreshCw,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import type { Ref } from 'react';
import type { Attention, AttentionItem, Channels, LowStock } from '@axis/contracts';
import { count, money, shortDay } from '../format';
import { StockTag } from '../ui/status';
import { describeAttention } from './attention-text';

const ICONS: Record<AttentionItem['kind'], LucideIcon> = {
  stock_out: CircleAlert,
  stock_low: TriangleAlert,
  orders_late: Clock,
  payment_pending: CreditCard,
  sync_stale: RefreshCw,
};
const TONES = { critical: 'text-negative', warning: 'text-caution', info: 'text-info' } as const;

interface AttentionProps {
  attention: Attention;
  /** Returns what a click should do, or null when there is nothing to open yet. */
  actionFor: (kind: AttentionItem['kind']) => (() => void) | null;
}
export function AttentionList({ attention, actionFor }: AttentionProps) {
  return (
    <ul>
      {attention.items.map((item) => {
        const { title, detail } = describeAttention(item);
        const Icon = ICONS[item.kind];
        const action = actionFor(item.kind);
        const row = (
          <>
            <Icon
              size={18}
              strokeWidth={1.75}
              className={`mt-px ${TONES[item.severity]}`}
              aria-hidden
            />
            <span>
              <span className="block font-semibold">{title}</span>
              <span className="block text-[12.5px] text-muted">{detail}</span>
            </span>
            <span className="text-[12.5px] whitespace-nowrap text-muted">
              <span className="sr-only">since </span>
              {shortDay(item.openedDay)}
            </span>
          </>
        );
        const layout = 'grid w-full grid-cols-[20px_1fr_auto] gap-2.5 px-4 py-3 text-left sm:px-5';
        return (
          <li key={`${item.kind}-${item.subject ?? ''}`} className="border-t border-line">
            {action ? (
              <button type="button" className={`eases ${layout} hover:bg-canvas`} onClick={action}>
                {row}
              </button>
            ) : (
              <div className={layout}>{row}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function ChannelBars({ data }: { data: Channels }) {
  const largest = Math.max(...data.channels.map((channel) => channel.netSalesMinor), 1);
  return (
    <ul className="space-y-4 px-4 pt-1.5 pb-5 sm:px-5">
      {data.channels.map((channel) => (
        <li key={channel.name}>
          <p className="flex justify-between gap-3">
            <span>
              {channel.name}{' '}
              <span className="text-[12.5px] text-muted">{count(channel.orderCount)} orders</span>
            </span>
            <span className="tabular-nums">{money(channel.netSalesMinor, data.currency)}</span>
          </p>
          <div
            className="mt-1.5 h-2 rounded-r bg-series"
            style={{ width: `${(channel.netSalesMinor / largest) * 100}%` }}
            aria-hidden
          />
        </li>
      ))}
    </ul>
  );
}

/** Available stock from zero, then reserved, with the reorder point marked. */
function StockLine({ item, scale }: { item: LowStock['items'][number]; scale: number }) {
  const width = (value: number) => (value / scale) * 100;
  return (
    <svg viewBox="0 0 100 16" preserveAspectRatio="none" className="mt-1.5 h-4 w-full" aria-hidden>
      <path d="M0 12.5H100" stroke="var(--color-rule)" vectorEffect="non-scaling-stroke" />
      <rect y="4" width={width(item.available)} height="8" fill="var(--color-series)" />
      <rect
        x={width(item.available) + (item.available ? 0.6 : 0)}
        y="4"
        width={width(item.reserved)}
        height="8"
        fill="var(--color-reserved)"
      />
      <path
        d={`M${width(item.reorderPoint)} 0V16`}
        stroke="var(--color-ink)"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function LowStockList({
  stock,
  listRef,
}: {
  stock: LowStock;
  listRef?: Ref<HTMLUListElement>;
}) {
  const scale = Math.max(...stock.items.map((i) => Math.max(i.onHand, i.reorderPoint))) * 1.15;
  return (
    <>
      <p className="flex flex-wrap gap-x-4 gap-y-1 px-4 pb-2.5 text-[12.5px] text-muted sm:px-5">
        <span>
          <i className="mr-1.5 inline-block size-2 rounded-full bg-series" />
          Available
        </span>
        <span>
          <i className="mr-1.5 inline-block size-2 rounded-full bg-reserved" />
          Reserved
        </span>
        <span>
          <i className="mr-1.5 inline-block h-3 w-[1.5px] bg-ink align-[-2px]" />
          Reorder point
        </span>
      </p>
      <ul ref={listRef}>
        {stock.items.map((item) => (
          <li
            key={`${item.sku}-${item.location}`}
            className="border-t border-line px-4 py-3 sm:px-5"
          >
            <div className="flex items-start justify-between gap-3">
              <p>
                <span className="font-semibold">
                  {item.product}
                  {item.variant && `, ${item.variant}`}
                </span>
                <span className="block text-[12.5px] text-muted">
                  {item.available} available, {item.reserved} reserved, reorder at{' '}
                  {item.reorderPoint}
                </span>
              </p>
              <StockTag state={item.state} />
            </div>
            <StockLine item={item} scale={scale} />
          </li>
        ))}
      </ul>
      {stock.total > stock.items.length && (
        <p className="border-t border-line px-4 py-2.5 text-[13px] text-muted sm:px-5">
          Showing the {stock.items.length} lowest of {stock.total}.
        </p>
      )}
    </>
  );
}
