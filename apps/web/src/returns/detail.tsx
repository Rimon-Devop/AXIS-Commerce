import { useQuery } from '@tanstack/react-query';
import { Ban, Check, PackageOpen, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import type { ReturnDetail } from '@axis/contracts';
import { get } from '../api';
import { dateTime, money, plural } from '../format';
import { NotFound } from '../pages/not-found';
import { isMissing } from '../ui/missing';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { Failed, Loading, Skeleton } from '../ui/states';
import { PaymentTag, ReturnTag } from '../ui/status';
import { Timeline } from '../ui/timeline';
import { ApproveDialog, ReceiveReturnDialog, RefundDialog, RejectDialog } from './dialogs';
import { REASONS } from './words';

export default function ReturnPage() {
  const { id = '' } = useParams();
  const { workspace, api, can } = useWorkspace();
  const entry = useQuery({
    queryKey: ['return', workspace.slug, id],
    queryFn: () => get<ReturnDetail>(`${api}/returns/${id}`),
    enabled: can('returns:read'),
  });
  if (!can('returns:read')) return <NoAccess title="Return" what="returns" />;
  if (isMissing(entry.error)) return <NotFound />;
  if (entry.isError && !entry.data) {
    return <Failed error={entry.error} retry={() => void entry.refetch()} what="this return" />;
  }
  if (!entry.data) {
    return (
      <Loading label="Loading return">
        <Skeleton className="h-9 w-52" />
        <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      </Loading>
    );
  }
  return <Entry key={id} entry={entry.data} />;
}

type Open = ReturnDetail['actions'][number] | null;

/** What the return waits for. */
const WAITS: Record<ReturnDetail['status'], string> = {
  requested: 'Waits for a decision.',
  approved: 'Waits for the goods to arrive.',
  received: 'The goods are here. Waits for the refund.',
  completed: 'Refund recorded. Nothing left to do.',
  rejected: 'Nothing was refunded.',
};

function Entry({ entry }: { entry: ReturnDetail }) {
  const { workspace, app, can } = useWorkspace();
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const may = (action: ReturnDetail['actions'][number]) => entry.actions.includes(action);
  const timezone = workspace.stores.find((s) => s.slug === entry.store)?.timezone ?? 'UTC';
  const primary = 'control control-primary max-sm:flex-1';
  const { order, currency } = entry;

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title={entry.returnNo}
        mark={<ReturnTag value={entry.status} />}
        back={{ to: `${app}/returns?store=${entry.store}`, label: 'Returns' }}
        detail={`Requested ${dateTime(entry.requestedAt, timezone)} for ${entry.customer.name}. ${WAITS[entry.status]}`}
      >
        {may('reject') && (
          <button type="button" className="control max-sm:flex-1" onClick={() => setOpen('reject')}>
            <Ban size={15} aria-hidden />
            Reject
          </button>
        )}
        {may('approve') && (
          <button type="button" className={primary} onClick={() => setOpen('approve')}>
            <Check size={16} aria-hidden />
            Approve
          </button>
        )}
        {may('receive') && (
          <button type="button" className={primary} onClick={() => setOpen('receive')}>
            <PackageOpen size={16} aria-hidden />
            Receive goods
          </button>
        )}
        {may('complete') && (
          <button type="button" className={primary} onClick={() => setOpen('complete')}>
            <Undo2 size={16} aria-hidden />
            Record refund
          </button>
        )}
      </PageHeader>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-4">
          <Items entry={entry} />
          <Panel title="History">
            <Timeline entries={entry.timeline} timezone={timezone} />
          </Panel>
        </div>
        <div className="grid min-w-0 gap-4 max-lg:md:grid-cols-2 max-lg:md:items-start">
          <Refund entry={entry} />
          <Panel title="Details">
            <dl className="space-y-2.5 px-4 pb-4 sm:px-5">
              {(
                [
                  [
                    'Order',
                    <span key="o">
                      <Link to={`${app}/orders/${order.id}`} className="link mr-2">
                        {order.orderNo}
                      </Link>
                      <PaymentTag value={order.payment} />
                    </span>,
                  ],
                  [
                    'Customer',
                    can('customers:read') ? (
                      <Link key="c" to={`${app}/customers/${entry.customer.id}`} className="link">
                        {entry.customer.name}
                      </Link>
                    ) : (
                      entry.customer.name
                    ),
                  ],
                  ['Reason', REASONS[entry.reason]],
                  ...(entry.note ? ([['Note', entry.note]] as const) : []),
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="grid grid-cols-[84px_minmax(0,1fr)] gap-2">
                  <dt className="text-muted">{label}</dt>
                  <dd className="break-words">{value}</dd>
                </div>
              ))}
            </dl>
          </Panel>
        </div>
      </div>
      <p className="text-[13px] text-muted">
        {entry.status === 'completed'
          ? `This return lowers net sales on the day ${order.orderNo} was placed, by ${money(entry.goodsMinor, currency)}.`
          : 'Sales figures change only when a return is completed.'}
      </p>

      {open === 'approve' && <ApproveDialog entry={entry} onClose={close} />}
      {open === 'reject' && <RejectDialog entry={entry} onClose={close} />}
      {open === 'receive' && <ReceiveReturnDialog entry={entry} onClose={close} />}
      {open === 'complete' && <RefundDialog entry={entry} onClose={close} />}
    </div>
  );
}

function Items({ entry }: { entry: ReturnDetail }) {
  const { app, can } = useWorkspace();
  const arrived = entry.status === 'received' || entry.status === 'completed';
  const condition = (item: ReturnDetail['items'][number]) =>
    item.restocked === null
      ? 'Not here yet'
      : [
          item.restocked && `${item.restocked} back in stock`,
          item.damaged && `${item.damaged} damaged`,
        ]
          .filter(Boolean)
          .join(', ');
  return (
    <Panel
      title="Goods"
      aside={<span className="text-[13px] text-muted">{plural(entry.units, 'unit')}</span>}
    >
      <ul>
        {entry.items.map((item) => (
          <li
            key={item.variantId}
            className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 border-t border-line px-4 py-3 sm:px-5"
          >
            <p className="font-medium">
              {can('products:read') && item.productId ? (
                <Link to={`${app}/products/${item.productId}`} className="link">
                  {item.title}
                </Link>
              ) : (
                item.title
              )}
            </p>
            <p className="text-right tabular-nums">
              {item.quantity} <span className="text-muted">×</span>
            </p>
            <p className="text-[13px] text-muted">{item.sku}</p>
            <p className="text-right text-[13px] text-muted">
              {entry.status === 'rejected' ? 'Not taken back' : condition(item)}
            </p>
          </li>
        ))}
      </ul>
      {arrived && entry.location && (
        <p className="border-t border-line px-4 py-2.5 text-[13px] text-muted sm:px-5">
          Restocked at {entry.location}.
        </p>
      )}
    </Panel>
  );
}

function Refund({ entry }: { entry: ReturnDetail }) {
  const { currency, order, status } = entry;
  if (status === 'rejected') {
    return (
      <Panel title="Refund">
        <p className="px-4 pb-4 text-muted sm:px-5">None. The return was rejected.</p>
      </Panel>
    );
  }
  const line = 'flex justify-between gap-4 py-1 tabular-nums';
  return (
    <Panel title={status === 'completed' ? 'Refund (simulated)' : 'Expected refund'}>
      <div className="px-4 pb-4 sm:px-5">
        <dl>
          <div className={line}>
            <dt className="text-muted">Goods after discount</dt>
            <dd>{money(entry.goodsMinor, currency)}</dd>
          </div>
          <div className={line}>
            <dt className="text-muted">Tax</dt>
            <dd>{money(entry.taxMinor, currency)}</dd>
          </div>
          <div className={`${line} mt-1.5 border-t border-line pt-2.5 text-base font-semibold`}>
            <dt>Total</dt>
            <dd>{money(entry.refundMinor, currency)}</dd>
          </div>
        </dl>
        <p className="mt-2 text-[13px] text-muted">
          {order.shippingMinor > 0 &&
            `Shipping of ${money(order.shippingMinor, currency)} is not given back. `}
          No payment service is connected.
        </p>
      </div>
    </Panel>
  );
}
