import type { OrdersQuery } from '@axis/contracts';

type Queue = NonNullable<OrdersQuery['queue']>;
/** What an empty queue means, and why that is usually good. */
export const EMPTY: Record<Queue | 'all', [string, string]> = {
  all: ['No orders yet', 'New orders for this store appear here.'],
  open: ['Everything is fulfilled', 'No order in this store is waiting to be sent.'],
  late: ['Nothing is late', 'No order has waited longer than 48 hours.'],
  ready: ['Nothing is ready to send', 'No paid order is waiting to be sent.'],
  draft: ['No drafts', 'Orders saved without placing them appear here.'],
  unpaid: ['No unpaid orders', 'Every confirmed order in this store is paid.'],
};
