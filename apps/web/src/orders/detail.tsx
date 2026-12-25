import { useQuery } from '@tanstack/react-query';
import { Ban, CreditCard, PackageCheck, PencilLine, Truck, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import type { OrderDetail } from '@axis/contracts';
import { get } from '../api';
import { dateTime, money, plural } from '../format';
import { NotFound } from '../pages/not-found';
import { isMissing } from '../ui/missing';
import { Notes } from '../ui/notes';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { Failed, Loading, Skeleton } from '../ui/states';
import { FulfillmentTag, OrderTag, PaymentTag, ReturnTag } from '../ui/status';
import { Timeline } from '../ui/timeline';
import { CancelDialog, ConfirmDialog, FulfillDialog, PaymentDialog } from './dialogs';
import { StartReturnDialog } from '../returns/dialogs';
import { MoneyLines } from './money-lines';

export default function OrderPage() {
  const { id = '' } = useParams();
  const { workspace, api, can } = useWorkspace();
  const order = useQuery({
    queryKey: ['order', workspace.slug, id],
    queryFn: () => get<OrderDetail>(`${api}/orders/${id}`),
    enabled: can('orders:read'),
  });
  if (!can('orders:read')) return <NoAccess title="Order" what="orders" />;
  if (isMissing(order.error)) return <NotFound />;
  if (order.isError && !order.data) {
    return <Failed error={order.error} retry={() => void order.refetch()} what="this order" />;
  }
  if (!order.data) {
    return (
      <Loading label="Loading order">
        <Skeleton className="h-9 w-52" />
        <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Skeleton className="h-80" />
          <Skeleton className="h-64" />
        </div>
      </Loading>
    );
  }
  return <Order key={id} order={order.data} />;
}

type Open = 'confirm' | 'pay' | 'fulfill' | 'cancel' | 'return' | null;

function Order({ order }: { order: OrderDetail }) {
  const { workspace, api, app, can } = useWorkspace();
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const may = (action: OrderDetail['actions'][number]) => order.actions.includes(action);
  const timezone = workspace.stores.find((s) => s.slug === order.store.slug)?.timezone ?? 'UTC';
  const partly = order.fulfillment === 'partiallyFulfilled';
  const overpaid = order.paidMinor - order.totalMinor;

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title={order.orderNo}
        back={{ to: `${app}/orders?store=${order.store.slug}`, label: 'Orders' }}
        detail={`${order.status === 'draft' ? 'Saved' : 'Placed'} ${dateTime(order.placedAt, timezone)} for ${order.customer.name}. ${order.store.name}, ${order.channel}.`}
      >
        {may('cancel') && (
          <button type="button" className="control max-sm:flex-1" onClick={() => setOpen('cancel')}>
            <Ban size={15} aria-hidden />
            {partly ? 'Cancel remaining' : 'Cancel order'}
          </button>
        )}
        {order.canReturn && (
          <button type="button" className="control max-sm:flex-1" onClick={() => setOpen('return')}>
            <Undo2 size={15} aria-hidden />
            Start a return
          </button>
        )}
        {may('edit') && (
          <Link to="edit" className="control max-sm:flex-1">
            <PencilLine size={15} aria-hidden />
            Edit draft
          </Link>
        )}
        {may('confirm') && (
          <button
            type="button"
            className="control control-primary max-sm:w-full"
            onClick={() => setOpen('confirm')}
          >
            <PackageCheck size={16} aria-hidden />
            Place order
          </button>
        )}
        {may('pay') && (
          <button
            type="button"
            className="control control-primary max-sm:flex-1"
            onClick={() => setOpen('pay')}
          >
            <CreditCard size={16} aria-hidden />
            Record payment
          </button>
        )}
        {may('fulfill') && (
          <button
            type="button"
            className="control control-primary max-sm:flex-1"
            onClick={() => setOpen('fulfill')}
          >
            <Truck size={16} aria-hidden />
            Send items
          </button>
        )}
      </PageHeader>

      <dl className="flex flex-wrap gap-x-8 gap-y-2.5 border-y border-rule py-3">
        {(
          [
            ['Order', <OrderTag key="o" value={order.status} />],
            ['Payment', <PaymentTag key="p" value={order.payment} />],
            [
              'Fulfillment',
              order.status === 'draft' ? (
                <span key="f" className="text-muted">
                  Not started
                </span>
              ) : (
                <FulfillmentTag key="f" order={order} />
              ),
            ],
          ] as const
        ).map(([label, tag]) => (
          <div key={label} className="flex items-center gap-2">
            <dt className="text-muted">{label}</dt>
            <dd>{tag}</dd>
          </div>
        ))}
      </dl>

      {order.store.type === 'imported' && (
        <p className="rounded-control bg-info-tint px-4 py-2.5 text-info">
          Imported from {order.store.name}
          {order.externalId && ` as ${order.externalId}`}. Change it in the store it comes from. You
          can still add internal notes.
        </p>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-4">
          <Items order={order} />
          {order.shipments.length > 0 && (
            <Panel title="Shipments">
              <ul>
                {order.shipments.map((shipment) => (
                  <li key={shipment.id} className="border-t border-line px-4 py-3 sm:px-5">
                    <p className="flex flex-wrap justify-between gap-x-4">
                      <span className="font-semibold">{shipment.trackingRef}</span>
                      <span className="text-muted">{dateTime(shipment.at, timezone)}</span>
                    </p>
                    <p className="text-muted">
                      {shipment.items.map((i) => `${i.quantity} × ${i.title}`).join(', ')}
                    </p>
                  </li>
                ))}
              </ul>
              <p className="border-t border-line px-4 py-2.5 text-[12.5px] text-muted sm:px-5">
                Tracking numbers are simulated. No carrier is connected.
              </p>
            </Panel>
          )}
          {order.returns.length > 0 && (
            <Panel title="Returns">
              <ul>
                {order.returns.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-3 sm:px-5"
                  >
                    <Link to={`${app}/returns/${entry.id}`} className="link font-semibold">
                      {entry.returnNo}
                    </Link>
                    <ReturnTag value={entry.status} />
                    <span className="ml-auto tabular-nums">
                      {plural(entry.units, 'unit')}
                      {entry.status !== 'rejected' &&
                        `, ${money(entry.refundMinor, entry.currency)}`}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <Panel title="History">
            {order.timeline.length ? (
              <Timeline entries={order.timeline} timezone={timezone} />
            ) : (
              <p className="px-5 pb-5 text-muted">Nothing recorded yet.</p>
            )}
          </Panel>
        </div>
        <div className="grid min-w-0 gap-4 max-lg:md:grid-cols-2 max-lg:md:items-start">
          <Panel title="Payment">
            <div className="px-4 pb-4 sm:px-5">
              <MoneyLines totals={order} />
              {order.paidMinor > 0 && (
                <p className="mt-2 flex justify-between border-t border-line pt-2.5 tabular-nums">
                  <span className="text-muted">Paid (simulated)</span>
                  <span>{money(order.paidMinor, order.currency)}</span>
                </p>
              )}
              {order.refundedMinor > 0 && (
                <p className="mt-2 flex justify-between tabular-nums">
                  <span className="text-muted">Refunded (simulated)</span>
                  <span>{money(-order.refundedMinor, order.currency)}</span>
                </p>
              )}
              {order.paidMinor > 0 && overpaid > 0 && (
                <p className="mt-2 text-[13px] text-caution">
                  {money(overpaid, order.currency)} more than the total was paid, because units were
                  cancelled. AXIS refunds returned goods only.
                </p>
              )}
            </div>
          </Panel>
          <Panel title="Customer">
            <p className="px-4 pb-4 sm:px-5">
              {can('customers:read') ? (
                <Link to={`${app}/customers/${order.customer.id}`} className="link">
                  {order.customer.name}
                </Link>
              ) : (
                order.customer.name
              )}
            </p>
          </Panel>
          <Notes
            notes={order.notes}
            path={`${api}/orders/${order.id}/notes`}
            timezone={timezone}
            canWrite={can('orders:note')}
          />
        </div>
      </div>

      {open === 'confirm' && <ConfirmDialog order={order} onClose={close} />}
      {open === 'pay' && <PaymentDialog order={order} onClose={close} />}
      {open === 'fulfill' && <FulfillDialog order={order} onClose={close} />}
      {open === 'return' && <StartReturnDialog order={order} onClose={close} />}
      {open === 'cancel' && <CancelDialog order={order} onClose={close} />}
    </div>
  );
}

function Items({ order }: { order: OrderDetail }) {
  const { app, can } = useWorkspace();
  const started = order.status !== 'draft' && order.status !== 'cancelled';
  const progress = (item: OrderDetail['items'][number]) =>
    [
      item.fulfilled && `${item.fulfilled} sent`,
      item.remaining && `${item.remaining} to send`,
      item.cancelled && `${item.cancelled} cancelled`,
      item.returned && `${item.returned} returned`,
    ]
      .filter(Boolean)
      .join(', ');
  const name = (item: OrderDetail['items'][number]) =>
    can('products:read') && item.productId ? (
      <Link to={`${app}/products/${item.productId}`} className="link">
        {item.title}
      </Link>
    ) : (
      item.title
    );
  return (
    <Panel
      title="Items"
      aside={
        <span className="text-[13px] text-muted">
          {plural(
            order.items.reduce((sum, item) => sum + item.quantity, 0),
            'unit',
          )}
        </span>
      }
    >
      <table className="grid-table hidden sm:table">
        <thead>
          <tr>
            <th scope="col">Product</th>
            <th scope="col">Location</th>
            <th scope="col" className="num">
              Price
            </th>
            <th scope="col" className="num">
              Quantity
            </th>
            <th scope="col" className="num">
              Amount
            </th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {order.items.map((item) => (
            <tr key={item.variantId} className="[&>*]:py-2.5">
              <th scope="row" className="font-normal">
                <span className="block font-medium">{name(item)}</span>
                <span className="text-[12.5px] text-muted">{item.sku}</span>
              </th>
              <td className="text-muted">{item.location ?? 'Not reserved'}</td>
              <td className="num">{money(item.unitPriceMinor, order.currency)}</td>
              <td className="num">
                <span className="block">{item.quantity}</span>
                {started && <span className="text-[12.5px] text-muted">{progress(item)}</span>}
              </td>
              <td className="num">
                <span className="block">{money(item.lineMinor, order.currency)}</span>
                {item.discountMinor > 0 && (
                  <span className="text-[12.5px] text-muted">
                    {money(-item.discountMinor, order.currency)}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="sm:hidden">
        {order.items.map((item) => (
          <li key={item.variantId} className="border-t border-line px-4 py-3">
            <p className="flex justify-between gap-3 font-medium">
              <span>{name(item)}</span>
              <span className="tabular-nums">{money(item.lineMinor, order.currency)}</span>
            </p>
            <p className="text-[13px] text-muted">
              {item.quantity} × {money(item.unitPriceMinor, order.currency)}, {item.sku}
              {item.location && `, ${item.location}`}
            </p>
            {started && <p className="text-[13px] text-muted">{progress(item)}</p>}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
