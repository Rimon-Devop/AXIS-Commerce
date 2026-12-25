import { Link } from 'react-router';
import type { CartLine } from '@axis/contracts';
import { money } from '../format';
import { Failed, Loading, Skeleton } from '../ui/states';
import { MAX_QUANTITY, setQuantity, useCart, useCartItems } from './cart';
import { Missing, Thumb, Totals, useStoreSlug, Wide } from './ui';

export default function CartPage() {
  const slug = useStoreSlug();
  const items = useCartItems(slug);
  const cart = useCart(slug, items);
  if (!items.length) {
    return <Missing title="Your cart is empty">Products you add stay here on this device.</Missing>;
  }
  return (
    <Wide className="pt-8 sm:pt-12">
      <title>Cart</title>
      <h1 className="text-3xl sm:text-5xl">Cart</h1>
      {cart.data ? (
        <div className="mt-6 grid items-start gap-x-16 gap-y-8 md:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <ul aria-label="Products in your cart" className="border-t border-rule">
            {cart.data.lines
              .filter((line) => items.some((item) => item.sku === line.sku))
              .map((line) => (
                <Line key={line.sku} line={line} currency={cart.data.store.currency} />
              ))}
          </ul>
          <section aria-label="Summary" className="bg-[#eef3f3] p-5 sm:p-7">
            <Totals totals={{ ...cart.data, currency: cart.data.store.currency }} />
            {cart.data.ready ? (
              <Link to={`/shop/${slug}/checkout`} className="buy mt-5 w-full">
                Go to checkout
              </Link>
            ) : (
              <p className="mt-5 font-semibold text-negative">
                Change the marked products to continue.
              </p>
            )}
          </section>
        </div>
      ) : cart.isError ? (
        <Failed error={cart.error} retry={() => void cart.refetch()} what="your cart" />
      ) : (
        <Loading label="Loading cart">
          <Skeleton className="mt-6 h-72" />
        </Loading>
      )}
    </Wide>
  );
}

function Line({ line, currency }: { line: CartLine; currency: Parameters<typeof money>[1] }) {
  const slug = useStoreSlug();
  const most = Math.max(line.quantity, Math.min(MAX_QUANTITY, line.maxQuantity));
  return (
    <li className="flex gap-4 border-b border-rule py-5 sm:gap-6">
      <Thumb image={line.image} />
      <div className="min-w-0 flex-1">
        <div className="flex justify-between gap-4">
          <h2 className="text-lg leading-snug font-semibold tracking-[-0.01em]">
            {line.slug ? (
              <Link
                to={`/shop/${slug}/products/${line.slug}?variant=${line.sku}`}
                className="hover:underline"
              >
                {line.title}
              </Link>
            ) : (
              line.title
            )}
          </h2>
          {line.state !== 'gone' && (
            <p className="font-semibold tabular-nums">{money(line.lineMinor, currency)}</p>
          )}
        </div>
        {line.state !== 'gone' && (
          <p className="text-muted tabular-nums">{money(line.unitPriceMinor, currency)} each</p>
        )}
        {line.state !== 'ok' && (
          <p className="mt-1 font-semibold text-negative">
            {line.state === 'gone'
              ? 'No longer sold. Remove it to continue.'
              : line.maxQuantity > 0
                ? `Only ${line.maxQuantity} left.`
                : 'Sold out. Remove it to continue.'}
          </p>
        )}
        <div className="mt-2.5 flex flex-wrap items-center gap-5">
          {line.maxQuantity > 0 && (
            <label className="inline-flex items-center gap-2.5">
              Quantity
              <select
                aria-label={`Quantity of ${line.title}`}
                className="field w-20"
                value={line.quantity}
                onChange={(event) => setQuantity(slug, line.sku, Number(event.target.value))}
              >
                {Array.from({ length: most }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            className="link min-h-11"
            aria-label={`Remove ${line.title}`}
            onClick={() => setQuantity(slug, line.sku, 0)}
          >
            Remove
          </button>
        </div>
      </div>
    </li>
  );
}
