import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Clock, MapPin, Truck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { FulfillmentOrder, FulfillmentQueue, Store } from '@axis/contracts';
import { get } from '../api';
import { count, dateTime, plural } from '../format';
import { pickStore, Select, StorePicker, useParamsState } from '../ui/filters';
import { Load } from '../ui/load';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { ProductMark } from '../ui/product-mark';
import { Empty, SkeletonRows } from '../ui/states';
import { Tag } from '../ui/status';
import { FulfillDialog } from './dialogs';

export default function FulfillmentPage() {
  const { workspace, can } = useWorkspace();
  const { get: param } = useParamsState();
  const store = pickStore(workspace, param('store'));
  if (!can('orders:read')) return <NoAccess title="Fulfillment" what="orders" />;
  if (!store) {
    return <Empty title="No stores yet">Orders appear once this workspace has a store.</Empty>;
  }
  return <Queue key={store.slug} store={store} />;
}

function Queue({ store }: { store: Store }) {
  const { workspace, api, app, can } = useWorkspace();
  const { get: param, update } = useParamsState();
  const [sending, setSending] = useState<FulfillmentOrder | null>(null);
  const chosen = param('location');
  const location = /^[0-9a-f]{24}$/.test(chosen ?? '') ? chosen : undefined;
  const query = { store: store.slug, location };
  const queue = useQuery({
    queryKey: ['fulfillment', workspace.slug, query],
    queryFn: () => get<FulfillmentQueue>(`${api}/fulfillment`, query),
    placeholderData: keepPreviousData,
  });
  const canSend = can('orders:write') && store.type === 'native';

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader title="Fulfillment" detail="Paid orders to pack, oldest first.">
        <StorePicker
          stores={workspace.stores}
          value={store.slug}
          onChange={(slug) => update({ store: slug, location: undefined })}
        />
        <Select
          label="Location"
          icon={MapPin}
          className="max-sm:flex-1"
          set={!!location}
          value={location ?? ''}
          options={[
            { value: '', label: 'All locations' },
            ...(queue.data?.locations ?? []).map((place) => ({
              value: place.id,
              label: `${place.name} (${count(place.units)})`,
            })),
          ]}
          onChange={(value) => update({ location: value })}
        />
      </PageHeader>

      <section aria-label="Orders to pack" className="rounded-panel border border-line bg-panel">
        <Load
          query={queue}
          what="the queue"
          skeleton={<SkeletonRows label="Loading the queue" rows={8} />}
        >
          {(data) => (
            <>
              {data.orders.length ? (
                <ol>
                  {data.orders.map((order) => (
                    <Row
                      key={order.id}
                      order={order}
                      timezone={store.timezone}
                      showLocation={!location}
                      {...(canSend ? { onSend: () => setSending(order) } : {})}
                    />
                  ))}
                </ol>
              ) : (
                <Empty title="Nothing to pack">
                  {location
                    ? 'No paid order waits at this location.'
                    : store.type === 'imported'
                      ? `Orders from ${store.name} are sent from the store they come from.`
                      : 'New paid orders appear here.'}
                </Empty>
              )}
              <p className="border-t border-line px-4 py-3 text-muted sm:px-5">
                {data.total > data.orders.length
                  ? `The oldest ${count(data.orders.length)} of ${count(data.total)} orders. `
                  : `${plural(data.total, 'order')} to pack. `}
                {data.unpaid > 0 && (
                  <>
                    {count(data.unpaid)} more {data.unpaid === 1 ? 'waits' : 'wait'} for payment.{' '}
                    <Link
                      to={`${app}/orders?store=${store.slug}&queue=unpaid`}
                      className="link inline-flex min-h-8 items-center max-sm:min-h-11"
                    >
                      Show unpaid orders
                    </Link>
                  </>
                )}
              </p>
            </>
          )}
        </Load>
      </section>
      {sending && (
        <FulfillDialog
          order={{
            id: sending.id,
            version: sending.version,
            items: sending.lines.map(({ quantity, ...line }) => ({ ...line, remaining: quantity })),
          }}
          onClose={() => setSending(null)}
        />
      )}
    </div>
  );
}

function Row({
  order,
  timezone,
  showLocation,
  onSend,
}: {
  order: FulfillmentOrder;
  timezone: string;
  showLocation: boolean;
  onSend?: () => void;
}) {
  const { app } = useWorkspace();
  return (
    <li
      aria-label={order.orderNo}
      className="grid gap-x-6 gap-y-3 border-b border-line px-4 py-4 last:border-0 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] sm:px-5"
    >
      <div>
        <Link to={`${app}/orders/${order.id}`} className="link inline-block py-0.5 font-semibold">
          {order.orderNo}
        </Link>
        <p>{order.customer}</p>
        <p className="text-[13px] text-muted">{dateTime(order.placedAt, timezone)}</p>
        {order.late && (
          <p className="mt-1.5">
            <Tag tone="caution" icon={Clock}>
              Over 48 hours
            </Tag>
          </p>
        )}
      </div>
      <ul className="space-y-2.5">
        {order.lines.map((line) => (
          <li key={line.variantId + line.location} className="flex items-center gap-3">
            <ProductMark category="" image={line.image} />
            <span className="w-8 shrink-0 text-right text-base font-semibold tabular-nums">
              {line.quantity}
              <span className="font-normal text-muted"> ×</span>
            </span>
            <span className="min-w-0">
              {line.title}
              <span className="block text-[12.5px] text-muted">
                {line.sku}
                {showLocation && `, ${line.location}`}
              </span>
            </span>
          </li>
        ))}
        {order.elsewhere > 0 && (
          <li className="text-[13px] text-muted">
            {plural(order.elsewhere, 'more unit')} at another location
          </li>
        )}
      </ul>
      {onSend && (
        <button
          type="button"
          className="control self-start"
          aria-label={`Send items for ${order.orderNo}`}
          onClick={onSend}
        >
          <Truck size={16} aria-hidden />
          Send items
        </button>
      )}
    </li>
  );
}
