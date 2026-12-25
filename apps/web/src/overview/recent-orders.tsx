import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { Orders, Store } from '@axis/contracts';
import { get } from '../api';
import { count } from '../format';
import { EMPTY } from '../orders/empty';
import { OrderRows } from '../orders/order-table';
import { Panel } from '../ui/panel';
import { Empty, Failed, SkeletonRows } from '../ui/states';
import { QUEUES, type Queue } from './filters';

/** Fills the column beside it on wide screens and stays short on phones. */
const PAGE = window.matchMedia('(min-width: 1180px)').matches ? '14' : '8';
interface Props {
  workspaceSlug: string;
  store: Store;
  queue: Queue | undefined;
  onQueue: (queue: Queue | undefined) => void;
}

export function RecentOrders({ workspaceSlug, store, queue, onQueue }: Props) {
  const orders = useQuery({
    queryKey: ['recent-orders', workspaceSlug, store.slug, queue ?? 'all'],
    queryFn: () =>
      get<Orders>(`/workspaces/${workspaceSlug}/orders`, {
        store: store.slug,
        queue,
        limit: PAGE,
      }),
  });
  const rows = orders.data?.items ?? [];
  const [emptyTitle, emptyText] = EMPTY[queue ?? 'all'];

  return (
    <Panel
      title="Orders"
      aside={
        <div role="group" aria-label="Filter orders" className="flex gap-4">
          {QUEUES.map(({ value, label }) => (
            <button
              key={label}
              type="button"
              className="tab"
              aria-pressed={value === queue}
              onClick={() => onQueue(value)}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      {orders.isPending ? (
        <SkeletonRows label="Loading orders" rows={7} />
      ) : orders.isError && !orders.data ? (
        <Failed error={orders.error} retry={() => void orders.refetch()} what="orders" />
      ) : rows.length === 0 ? (
        <Empty title={emptyTitle}>{emptyText}</Empty>
      ) : (
        <>
          <OrderRows orders={rows} timezone={store.timezone} />
          <p className="mt-auto border-t border-line px-4 py-3 sm:px-5">
            <Link
              to={`/app/${workspaceSlug}/orders?store=${store.slug}${queue ? `&queue=${queue}` : ''}`}
              className="link inline-flex items-center max-sm:min-h-11"
            >
              View all {count(orders.data.total)} orders
            </Link>
          </p>
        </>
      )}
    </Panel>
  );
}
