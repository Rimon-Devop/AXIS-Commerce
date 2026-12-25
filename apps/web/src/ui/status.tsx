import { Ban, Check, Clock, PackageOpen, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import type { OrderRow } from '@axis/contracts';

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
};
export const PaymentTag = ({ value }: { value: OrderRow['payment'] }) => (
  <Tag {...PAYMENT[value]} />
);

const FULFILLMENT: Record<OrderRow['fulfillment'], TagProps> = {
  unfulfilled: { tone: 'caution', icon: Clock, children: 'Unfulfilled' },
  partiallyFulfilled: { tone: 'info', icon: PackageOpen, children: 'Part fulfilled' },
  fulfilled: { tone: 'positive', icon: Check, children: 'Fulfilled' },
};
export function FulfillmentTag({ order }: { order: OrderRow }) {
  if (order.status === 'cancelled') {
    return (
      <Tag tone="neutral" icon={Ban}>
        Cancelled
      </Tag>
    );
  }
  return <Tag {...FULFILLMENT[order.fulfillment]} />;
}

export function StockTag({ state }: { state: 'out' | 'low' }) {
  return state === 'out' ? (
    <Tag tone="negative" icon={X}>
      Out of stock
    </Tag>
  ) : (
    <Tag tone="caution" icon={TriangleAlert}>
      Low
    </Tag>
  );
}
