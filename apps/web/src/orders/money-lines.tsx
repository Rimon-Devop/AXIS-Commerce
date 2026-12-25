import type { Currency } from '@axis/commerce-domain';
import { money } from '../format';

interface Totals {
  currency: Currency;
  merchandiseMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
}
/** The same sum on every order screen. All amounts come from the server. */
export function MoneyLines({ totals }: { totals: Totals }) {
  const line = 'flex justify-between gap-4 py-1 tabular-nums';
  const rows: [string, number][] = [
    ['Merchandise', totals.merchandiseMinor],
    ['Discount', 0 - totals.discountMinor],
    ['Shipping', totals.shippingMinor],
    ['Tax (flat demo rate)', totals.taxMinor],
  ];
  return (
    <dl>
      {rows.map(([label, amount]) => (
        <div key={label} className={line}>
          <dt className="text-muted">{label}</dt>
          <dd>{money(amount, totals.currency)}</dd>
        </div>
      ))}
      <div className={`${line} mt-1.5 border-t border-line pt-2.5 text-base font-semibold`}>
        <dt>Total</dt>
        <dd>{money(totals.totalMinor, totals.currency)}</dd>
      </div>
    </dl>
  );
}
