import { Link } from 'react-router';
import type { MovementRow } from '@axis/contracts';
import { count, dateTime, signed } from '../format';
import { useWorkspace } from '../ui/page';

export const MOVEMENTS: Record<MovementRow['type'], string> = {
  opening: 'Opening',
  received: 'Received',
  adjusted: 'Adjusted',
  transferredOut: 'Transferred out',
  transferredIn: 'Transferred in',
  reserved: 'Reserved',
  released: 'Released',
  fulfilled: 'Sent',
  returned: 'Returned',
};

const change = (row: MovementRow) =>
  [
    row.onHandChange && `${signed(row.onHandChange)} on hand`,
    row.reservedChange && `${signed(row.reservedChange)} reserved`,
  ]
    .filter(Boolean)
    .join(', ') || 'No change';

function Why({ row }: { row: MovementRow }) {
  const { app, can } = useWorkspace();
  if (!row.order) return <>{row.reason}</>;
  return can('orders:read') ? (
    <Link to={`${app}/orders/${row.order.id}`} className="link max-sm:inline-block max-sm:py-1">
      {row.order.orderNo}
    </Link>
  ) : (
    <>{row.order.orderNo}</>
  );
}

interface Props {
  rows: MovementRow[];
  timezone: string;
  /** Adds product and location, for lists that cover more than one. */
  full?: boolean;
}
export function MovementRows({ rows, timezone, full }: Props) {
  const { app, can } = useWorkspace();
  const product = (row: MovementRow) =>
    can('products:read') ? (
      <Link
        to={`${app}/products/${row.productId}`}
        className="link max-sm:inline-block max-sm:py-1"
      >
        {row.title}
      </Link>
    ) : (
      row.title
    );
  return (
    <div className="@container">
      <table className={`grid-table hidden ${full ? 'sm:table' : '@min-[720px]:table'}`}>
        <thead>
          <tr>
            <th scope="col">Time</th>
            <th scope="col">Movement</th>
            {full ? <th scope="col">Product</th> : <th scope="col">SKU</th>}
            {full && (
              <th scope="col" className="max-md:hidden">
                Location
              </th>
            )}
            <th scope="col">Reason or order</th>
            <th scope="col">Change</th>
            <th scope="col" className="num max-md:hidden">
              On hand after
            </th>
            {full && (
              <th scope="col" className="max-lg:hidden">
                By
              </th>
            )}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="whitespace-nowrap text-muted">{dateTime(row.at, timezone)}</td>
              <td className="whitespace-nowrap">{MOVEMENTS[row.type]}</td>
              <td className={full ? '' : 'whitespace-nowrap'}>{full ? product(row) : row.sku}</td>
              {full && <td className="text-muted max-md:hidden">{row.location}</td>}
              <td>
                <Why row={row} />
              </td>
              <td className="lg:whitespace-nowrap">{change(row)}</td>
              <td className="num max-md:hidden">{count(row.onHandAfter)}</td>
              {full && <td className="text-muted max-lg:hidden">{row.actor}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className={`border-t border-line ${full ? 'sm:hidden' : '@min-[720px]:hidden'}`}>
        {rows.map((row) => (
          <li key={row.id} className="border-b border-line px-4 py-3 last:border-0">
            <p className="flex justify-between gap-3">
              <span className="font-semibold">{MOVEMENTS[row.type]}</span>
              <span className="tabular-nums">{change(row)}</span>
            </p>
            <p>{full ? product(row) : row.sku}</p>
            <p className="flex justify-between gap-3 text-[13px] text-muted">
              <span>
                <Why row={row} />, {row.actor}
              </span>
              <span className="whitespace-nowrap">{dateTime(row.at, timezone)}</span>
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
