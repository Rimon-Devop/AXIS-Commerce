import { Link } from 'react-router';
import type { OrderRow } from '@axis/contracts';
import { count, dateTime, money, plural } from '../format';
import { useWorkspace } from '../ui/page';
import { FulfillmentTag, PaymentTag } from '../ui/status';

interface Props {
  orders: OrderRow[];
  timezone: string;
  /** Adds channel and units where the table has the page to itself. */
  full?: boolean;
  /** Leaves out the name on the page of that customer. */
  ofOne?: boolean;
}

function OrderTable({ orders, timezone, full, ofOne }: Props) {
  const { app } = useWorkspace();
  const customer = ofOne ? 'hidden' : full ? '' : 'max-md:hidden lg:max-[1380px]:hidden';
  return (
    <table className={`grid-table hidden ${full ? '@min-[640px]:table' : 'sm:table'}`}>
      <thead>
        <tr>
          <th scope="col">Order</th>
          <th scope="col">Placed</th>
          <th scope="col" className={customer}>
            Customer
          </th>
          {full && (
            <th scope="col" className="@max-[800px]:hidden">
              Channel
            </th>
          )}
          <th scope="col">Payment</th>
          <th scope="col">Fulfillment</th>
          {full && (
            <th scope="col" className="num @max-[800px]:hidden">
              Units
            </th>
          )}
          <th scope="col" className="num">
            Total
          </th>
        </tr>
      </thead>
      <tbody className="whitespace-nowrap tabular-nums">
        {orders.map((order) => (
          <tr key={order.id} className="relative hover:bg-canvas/70">
            <th scope="row">
              {/* The link covers the row, so the whole row can be clicked. */}
              <Link
                to={`${app}/orders/${order.id}`}
                className="font-semibold text-brand-strong after:absolute after:inset-0"
              >
                {order.orderNo}
              </Link>
            </th>
            <td className="text-muted">{dateTime(order.placedAt, timezone)}</td>
            <td className={customer}>{order.customer}</td>
            {full && <td className="text-muted @max-[800px]:hidden">{order.channel}</td>}
            <td>
              <PaymentTag value={order.payment} />
            </td>
            <td>
              <FulfillmentTag order={order} />
            </td>
            {full && <td className="num @max-[800px]:hidden">{count(order.units)}</td>}
            <td className="num">{money(order.totalMinor, order.currency)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function OrderCards({ orders, timezone, full, ofOne }: Props) {
  const { app } = useWorkspace();
  return (
    <ul className={`border-t border-line ${full ? '@min-[640px]:hidden' : 'sm:hidden'}`}>
      {orders.map((order) => (
        <li
          key={order.id}
          className="relative space-y-1.5 border-b border-line px-4 py-3 last:border-0"
        >
          <p className="flex justify-between gap-3 font-semibold tabular-nums">
            <Link
              to={`${app}/orders/${order.id}`}
              className="text-brand-strong after:absolute after:inset-0"
            >
              {order.orderNo}
            </Link>
            <span>{money(order.totalMinor, order.currency)}</span>
          </p>
          <p className="flex justify-between gap-3 text-muted">
            <span>
              {!ofOne && `${order.customer}, `}
              {order.channel}
            </span>
            <span className="whitespace-nowrap">{dateTime(order.placedAt, timezone)}</span>
          </p>
          <p className="flex items-center gap-1.5">
            <FulfillmentTag order={order} />
            <PaymentTag value={order.payment} />
            <span className="ml-auto text-[12.5px] text-muted">{plural(order.units, 'unit')}</span>
          </p>
        </li>
      ))}
    </ul>
  );
}

export function OrderRows(props: Props) {
  return (
    <div className="@container">
      <OrderTable {...props} />
      <OrderCards {...props} />
    </div>
  );
}
