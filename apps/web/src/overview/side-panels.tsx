import {
  CircleAlert,
  Clock,
  CreditCard,
  RefreshCw,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { Link } from 'react-router';
import type { Attention, AttentionItem, Channels, LowStock } from '@axis/contracts';
import { count, money, shortDay } from '../format';
import { StockLegend, StockLine } from '../ui/stock-line';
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
  /** Where the problem can be solved, or null when there is no screen for it yet. */
  linkFor: (kind: AttentionItem['kind']) => string | null;
}
export function AttentionList({ attention, linkFor }: AttentionProps) {
  return (
    <ul>
      {attention.items.map((item) => {
        const { title, detail } = describeAttention(item);
        const Icon = ICONS[item.kind];
        const link = linkFor(item.kind);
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
            {link ? (
              <Link to={link} className={`eases ${layout} hover:bg-canvas`}>
                {row}
              </Link>
            ) : (
              <div className={layout}>{row}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

interface ChannelProps {
  data: Channels;
  /** Null for roles without sales analytics. */
  linkFor: ((id: string) => string) | null;
}
export function ChannelBars({ data, linkFor }: ChannelProps) {
  const largest = Math.max(...data.channels.map((channel) => channel.netSalesMinor), 1);
  return (
    <ul className="space-y-4 px-4 pt-1.5 pb-5 sm:px-5">
      {data.channels.map((channel) => (
        <li key={channel.id} className="relative">
          <p className="flex justify-between gap-3">
            <span>
              {linkFor ? (
                <Link
                  to={linkFor(channel.id)}
                  className="link after:absolute after:-inset-y-1.5 after:inset-x-0"
                >
                  {channel.name}
                </Link>
              ) : (
                channel.name
              )}{' '}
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

export function LowStockList({ stock }: { stock: LowStock }) {
  const scale = Math.max(...stock.items.map((i) => Math.max(i.onHand, i.reorderPoint))) * 1.15;
  return (
    <>
      <StockLegend className="px-4 pb-2.5 sm:px-5" />
      <ul>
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
            <div className="mt-1.5">
              <StockLine item={item} scale={scale} />
            </div>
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
