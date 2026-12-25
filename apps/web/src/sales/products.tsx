import { Link } from 'react-router';
import type { SalesProduct, SalesProducts } from '@axis/contracts';
import { count, money, percent, plural } from '../format';
import { Change } from '../ui/figures';
import { useWorkspace } from '../ui/page';
import { ProductMark } from '../ui/product-mark';

interface Props {
  data: SalesProducts;
  /** Null for roles that cannot open orders. */
  orders: ((sku: string) => string) | null;
}

export function ProductRanking({ data, orders }: Props) {
  const { app } = useWorkspace();
  const { currency, comparison } = data;
  const compared = comparison.coverage === 'complete';
  const link = (row: SalesProduct) => `${app}/products/${row.productId}`;
  const sold = (row: SalesProduct) =>
    orders ? (
      <Link
        to={orders(row.sku)}
        className="link"
        aria-label={`${row.orderCount} orders with ${row.title}`}
      >
        {count(row.orderCount)}
      </Link>
    ) : (
      count(row.orderCount)
    );
  const change = (row: SalesProduct) =>
    row.change === null ? <span className="text-muted">New</span> : <Change ratio={row.change} />;
  return (
    <>
      <table className="grid-table hidden sm:table">
        <thead>
          <tr>
            <th scope="col">Product</th>
            <th scope="col" className="num">
              Units
            </th>
            <th scope="col" className="num">
              Orders
            </th>
            <th scope="col" className="num">
              Net sales
            </th>
            <th scope="col" className="num">
              Share
            </th>
            {compared && (
              <th scope="col" className="num">
                Change
              </th>
            )}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {data.items.map((row) => (
            <tr key={row.variantId} className="[&>*]:py-1.5">
              <th scope="row">
                <span className="flex items-center gap-3">
                  <ProductMark category={row.category} image={row.image} />
                  <span>
                    <Link to={link(row)} className="link font-semibold">
                      {row.title}
                    </Link>
                    <span className="block text-[12.5px] font-normal text-muted">{row.sku}</span>
                  </span>
                </span>
              </th>
              <td className="num">{count(row.units)}</td>
              <td className="num">{sold(row)}</td>
              <td className="num whitespace-nowrap">{money(row.netMinor, currency)}</td>
              <td className="num text-muted">{row.share === null ? '–' : percent(row.share)}</td>
              {compared && <td className="num whitespace-nowrap">{change(row)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="sm:hidden">
        {data.items.map((row) => (
          <li
            key={row.variantId}
            className="relative flex items-center gap-3 border-t border-line px-4 py-3"
          >
            <ProductMark category={row.category} image={row.image} />
            <div className="min-w-0 flex-1">
              <p className="flex justify-between gap-3">
                <Link
                  to={link(row)}
                  className="font-semibold text-brand-strong after:absolute after:inset-0"
                >
                  {row.title}
                </Link>
                <span className="tabular-nums">{money(row.netMinor, currency)}</span>
              </p>
              <p className="flex justify-between gap-3 text-[13px] text-muted">
                <span>
                  {plural(row.units, 'unit')}, {plural(row.orderCount, 'order')}
                </span>
                {compared && change(row)}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
