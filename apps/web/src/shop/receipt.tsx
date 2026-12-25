import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import type { Receipt } from '@axis/contracts';
import { get } from '../api';
import { dateTime, money, plural } from '../format';
import { isMissing } from '../ui/missing';
import { Failed, Loading, Skeleton } from '../ui/states';
import { Missing, Thumb, Totals, useStoreSlug, Wide } from './ui';

export default function ReceiptPage() {
  const { receiptToken = '' } = useParams();
  const receipt = useQuery({
    queryKey: ['shop', 'receipt', receiptToken],
    queryFn: () => get<Receipt>(`/public/orders/${encodeURIComponent(receiptToken)}`),
    // Coming back to this page shows what happened to the order meanwhile.
    staleTime: 0,
  });
  if (isMissing(receipt.error)) {
    return (
      <Missing title="This receipt is not available">
        The link may be wrong. Demo orders are also deleted together with their demo copy.
      </Missing>
    );
  }
  if (receipt.isError && !receipt.data) {
    return (
      <Wide className="py-12">
        <Failed error={receipt.error} retry={() => void receipt.refetch()} what="this receipt" />
      </Wide>
    );
  }
  if (!receipt.data) {
    return (
      <Wide className="py-12">
        <Loading label="Loading receipt">
          <Skeleton className="h-96" />
        </Loading>
      </Wide>
    );
  }
  return <Paid receipt={receipt.data} />;
}

function headline({ status, fulfillment }: Receipt): [string, string] {
  if (status === 'cancelled') {
    return ['Order cancelled', 'The simulated payment was voided. Nothing will be sent.'];
  }
  if (fulfillment === 'fulfilled') return ['On its way', 'Everything in this order was sent.'];
  if (fulfillment === 'partiallyFulfilled') {
    return ['Partly on its way', 'Some products were sent. The rest follows.'];
  }
  return ['Thank you', 'Your order is waiting to be packed.'];
}

function Paid({ receipt }: { receipt: Receipt }) {
  const slug = useStoreSlug();
  const [title, text] = headline(receipt);
  const { store, manage } = receipt;
  return (
    <Wide className="pt-8 sm:pt-12">
      <title>{`${receipt.orderNo} · ${store.name}`}</title>
      <div className="grid items-start gap-x-16 gap-y-8 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div>
          <h1 className="text-[clamp(38px,6vw,72px)] leading-none">{title}</h1>
          <p className="mt-4 text-xl">{text}</p>
          <p className="mt-2 text-muted">
            Order <strong className="font-semibold text-ink">{receipt.orderNo}</strong>, placed{' '}
            {dateTime(receipt.placedAt, receipt.timezone)} by the shop’s demo clock.
          </p>
          {manage && (
            <div className="mt-7 bg-ink p-5 text-white sm:p-7">
              <h2 className="text-xl">See it from the other side</h2>
              <p className="mt-1.5 max-w-[52ch] text-[#c8d4d8]">
                The same order is in AXIS now, with its stock on hold. Send it there, then come back
                to this page.
              </p>
              <Link
                to={`/app/${manage.workspace}/orders/${manage.orderId}`}
                className="buy mt-5 text-ink"
              >
                Open this order in AXIS
              </Link>
            </div>
          )}
          <ul aria-label="Products" className="mt-8 border-t border-rule">
            {receipt.items.map((item) => (
              <li key={item.sku} className="flex gap-4 border-b border-rule py-4">
                <Thumb image={item.image} />
                <div className="min-w-0 flex-1">
                  <p className="flex justify-between gap-4 font-semibold">
                    <span>{item.title}</span>
                    <span className="tabular-nums">{money(item.lineMinor, store.currency)}</span>
                  </p>
                  <p className="text-muted tabular-nums">
                    {item.quantity} × {money(item.unitPriceMinor, store.currency)}
                    {item.sent > 0 && `, ${item.sent} sent`}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          {receipt.shipments.length > 0 && (
            <section className="mt-7">
              <h2 className="text-xl">{plural(receipt.shipments.length, 'parcel')}</h2>
              <ul className="mt-1.5">
                {receipt.shipments.map((shipment) => (
                  <li key={shipment.trackingRef} className="text-muted">
                    <span className="font-semibold text-ink">{shipment.trackingRef}</span>, sent{' '}
                    {dateTime(shipment.at, receipt.timezone)}. Simulated tracking number.
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <section aria-label="Summary" className="bg-[#eef3f3] p-5 sm:p-7">
          <Totals totals={{ ...receipt, currency: store.currency }} />
          <p className="mt-4 text-muted">
            {receipt.payment === 'voided'
              ? 'The simulated payment was voided.'
              : receipt.refundedMinor > 0
                ? `${money(receipt.refundedMinor, store.currency)} was refunded for returned products. Payment and refund are simulated.`
                : 'Paid with a simulated payment. No money moved.'}
          </p>
          <Link to={`/shop/${slug}`} className="link mt-3 inline-flex min-h-11 items-center">
            Keep shopping
          </Link>
        </section>
      </div>
    </Wide>
  );
}
