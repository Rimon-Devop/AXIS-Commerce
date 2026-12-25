import {
  Archive,
  Ban,
  Check,
  Clock,
  PackageOpen,
  PencilLine,
  TriangleAlert,
  Undo2,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { InventoryRow, OrderRow, ReturnRow } from '@axis/contracts';

const TONES = {
  positive: 'bg-positive-tint text-positive',
  negative: 'bg-negative-tint text-negative',
  caution: 'bg-caution-tint text-caution',
  info: 'bg-info-tint text-info',
  neutral: 'bg-neutral-tint text-muted',
} as const;

interface TagProps {
  tone: keyof typeof TONES;
  icon: LucideIcon;
  children: string;
}
export function Tag({ tone, icon: Icon, children }: TagProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-[5px] py-0.5 pr-2 pl-1.5 text-[12.5px] font-medium whitespace-nowrap ${TONES[tone]}`}
    >
      <Icon size={13} strokeWidth={2.2} aria-hidden />
      {children}
    </span>
  );
}

const PAYMENT: Record<OrderRow['payment'], TagProps> = {
  simulatedPaid: { tone: 'positive', icon: Check, children: 'Paid' },
  unpaid: { tone: 'caution', icon: Clock, children: 'Unpaid' },
  simulatedFailed: { tone: 'negative', icon: X, children: 'Failed' },
  voided: { tone: 'neutral', icon: Ban, children: 'Voided' },
  simulatedPartRefund: { tone: 'info', icon: Undo2, children: 'Part refunded' },
  simulatedRefunded: { tone: 'neutral', icon: Undo2, children: 'Refunded' },
};
export const PaymentTag = ({ value }: { value: OrderRow['payment'] }) => (
  <Tag {...PAYMENT[value]} />
);

const FULFILLMENT: Record<OrderRow['fulfillment'], TagProps> = {
  unfulfilled: { tone: 'caution', icon: Clock, children: 'Unfulfilled' },
  partiallyFulfilled: { tone: 'info', icon: PackageOpen, children: 'Part fulfilled' },
  fulfilled: { tone: 'positive', icon: Check, children: 'Fulfilled' },
};
/** One tag for lists. Drafts and cancelled orders have nothing to send. */
export function FulfillmentTag({ order }: { order: Pick<OrderRow, 'status' | 'fulfillment'> }) {
  if (order.status === 'draft') return <OrderTag value="draft" />;
  if (order.status === 'cancelled') {
    return (
      <Tag tone="neutral" icon={Ban}>
        Cancelled
      </Tag>
    );
  }
  return <Tag {...FULFILLMENT[order.fulfillment]} />;
}

const ORDER: Record<OrderRow['status'], TagProps> = {
  draft: { tone: 'neutral', icon: PencilLine, children: 'Draft' },
  confirmed: { tone: 'info', icon: Check, children: 'Confirmed' },
  completed: { tone: 'positive', icon: Check, children: 'Completed' },
  cancelled: { tone: 'neutral', icon: Ban, children: 'Cancelled' },
};
export const OrderTag = ({ value }: { value: OrderRow['status'] }) => <Tag {...ORDER[value]} />;

const RETURN: Record<ReturnRow['status'], TagProps> = {
  requested: { tone: 'caution', icon: Clock, children: 'Requested' },
  approved: { tone: 'info', icon: Check, children: 'Approved' },
  received: { tone: 'info', icon: PackageOpen, children: 'Received' },
  completed: { tone: 'positive', icon: Check, children: 'Completed' },
  rejected: { tone: 'neutral', icon: Ban, children: 'Rejected' },
};
export const ReturnTag = ({ value }: { value: ReturnRow['status'] }) => <Tag {...RETURN[value]} />;

const STOCK: Record<InventoryRow['state'], TagProps> = {
  ok: { tone: 'positive', icon: Check, children: 'In stock' },
  low: { tone: 'caution', icon: TriangleAlert, children: 'Low' },
  out: { tone: 'negative', icon: X, children: 'Out of stock' },
};
export const StockTag = ({ state }: { state: InventoryRow['state'] }) => <Tag {...STOCK[state]} />;

export const ArchivedTag = () => (
  <Tag tone="neutral" icon={Archive}>
    Archived
  </Tag>
);
