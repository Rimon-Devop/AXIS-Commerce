import { useInfiniteQuery } from '@tanstack/react-query';
import type { Ref } from 'react';
import type { OrderRow, Orders, Store } from '@axis/contracts';
import { get } from '../api';
import { dateTime, money } from '../format';
import { Panel } from '../ui/panel';
import { Empty, Failed, SkeletonRows } from '../ui/states';
import { FulfillmentTag, PaymentTag } from '../ui/status';
import { QUEUES, type Queue } from './filters';

/** Fills the column beside it on wide screens and stays short on phones. */
const PAGE = window.matchMedia('(min-width: 1180px)').matches ? '14' : '8';
const EMPTY: Record<Queue | 'all', [string, string]> = {
  all: ['No orders yet', 'New orders for this store appear here.'],
  open: ['Everything is fulfilled', 'No order in this store is waiting to be sent.'],
  late: ['Nothing is late', 'No order has waited longer than 48 hours.'],
  unpaid: ['No unpaid orders', 'Every confirmed order in this store is paid.'],
};

function OrderTable({ orders, timezone }: { orders: OrderRow[]; timezone: string }) {
  return (
    <table className="hidden w-full sm:table">
      <thead>
        <tr className="text-left text-[12.5px] whitespace-nowrap text-muted [&>th]:border-b [&>th]:border-line [&>th]:px-2.5 [&>th]:py-2 [&>th]:font-medium [&>th:first-child]:pl-5 [&>th:last-child]:pr-5">
          <th scope="col">Order</th>
          <th scope="col">Placed</th>
          <th scope="col" className="max-md:hidden lg:max-[1380px]:hidden">
            Customer
          </th>
          <th scope="col">Payment</th>
          <th scope="col">Fulfillment</th>
          <th scope="col" className="text-right">
            Total
          </th>
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {orders.map((order) => (
          <tr
            key={order.id}
            className="h-11 whitespace-nowrap [&>*]:border-b [&>*]:border-line/60 [&>*]:px-2.5 last:[&>*]:border-0 [&>*:first-child]:pl-5 [&>*:last-child]:pr-5"
          >
            <th scope="row" className="text-left font-semibold">
              {order.orderNo}
            </th>
            <td className="text-muted">{dateTime(order.placedAt, timezone)}</td>
            <td className="max-md:hidden lg:max-[1380px]:hidden">{order.customer}</td>
            <td>
              <PaymentTag value={order.payment} />
            </td>
            <td>
              <FulfillmentTag order={order} />
            </td>
            <td className="text-right">{money(order.totalMinor, order.currency)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function OrderCards({ orders, timezone }: { orders: OrderRow[]; timezone: string }) {
  return (
    <ul className="border-t border-line sm:hidden">
      {orders.map((order) => (
        <li key={order.id} className="space-y-1.5 border-b border-line px-4 py-3 last:border-0">
          <p className="flex justify-between gap-3 font-semibold tabular-nums">
            <span>{order.orderNo}</span>
            <span>{money(order.totalMinor, order.currency)}</span>
          </p>
          <p className="flex justify-between gap-3 text-muted">
            <span>
              {order.customer}, {order.channel}
            </span>
            <span className="whitespace-nowrap">{dateTime(order.placedAt, timezone)}</span>
          </p>
          <p className="flex gap-1.5">
            <FulfillmentTag order={order} />
            <PaymentTag value={order.payment} />
          </p>
        </li>
      ))}
    </ul>
  );
}

interface Props {
  workspaceSlug: string;
  store: Store;
  queue: Queue | undefined;
  onQueue: (queue: Queue | undefined) => void;
  panelRef: Ref<HTMLElement>;
}

export function RecentOrders({ workspaceSlug, store, queue, onQueue, panelRef }: Props) {
  const orders = useInfiniteQuery({
    queryKey: ['orders', workspaceSlug, store.slug, queue ?? 'all'],
    queryFn: ({ pageParam }) =>
      get<Orders>(`/workspaces/${workspaceSlug}/orders`, {
        store: store.slug,
        queue,
        limit: PAGE,
        cursor: pageParam,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const rows = orders.data?.pages.flatMap((page) => page.items) ?? [];
  const [emptyTitle, emptyText] = EMPTY[queue ?? 'all'];

  return (
    <Panel
      title="Orders"
      panelRef={panelRef}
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
          <OrderTable orders={rows} timezone={store.timezone} />
          <OrderCards orders={rows} timezone={store.timezone} />
          {orders.hasNextPage && (
            <div className="mt-auto border-t border-line px-4 py-2.5 sm:px-5">
              <button
                type="button"
                className="control control-small"
                disabled={orders.isFetchingNextPage}
                onClick={() => void orders.fetchNextPage()}
              >
                {orders.isFetchingNextPage ? 'Loading…' : 'Show older orders'}
              </button>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
