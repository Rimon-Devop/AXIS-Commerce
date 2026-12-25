import type { AttentionItem } from '@axis/contracts';
import { plural } from '../format';

export interface AttentionText {
  title: string;
  detail: string;
}

export function describeAttention(item: AttentionItem): AttentionText {
  switch (item.kind) {
    case 'stock_out':
      return {
        title: `${plural(item.count, 'product')} out of stock`,
        detail: 'Nothing left to sell',
      };
    case 'stock_low':
      return {
        title: `${plural(item.count, 'product')} running low`,
        detail: 'At or below the reorder point',
      };
    case 'orders_late':
      return {
        title: `${plural(item.count, 'order')} waiting over 48 hours`,
        detail: 'Not fully fulfilled',
      };
    case 'payment_pending':
      return {
        title: `${plural(item.count, 'order')} awaiting payment`,
        detail: 'Confirmed but unpaid',
      };
    case 'sync_stale':
      return {
        title: `${item.subject ?? 'A store'} is out of date`,
        detail: 'No simulated sync for over 24 hours',
      };
  }
}
