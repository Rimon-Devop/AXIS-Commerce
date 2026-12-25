import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Cart, Checkout, Session } from '@axis/contracts';
import { ApiError, loadSession, post, queryClient, SESSION_KEY } from '../api';
import { money, plural } from '../format';
import { useCommand } from '../ui/form';
import { Failed, Loading, Skeleton } from '../ui/states';
import { emptyCart, useCart, useCartItems } from './cart';
import { flush, orderTracking, track, useTrack } from './tracking';
import { Missing, Notice, Totals, useStoreSlug, Wide } from './ui';

export default function CheckoutPage() {
  const slug = useStoreSlug();
  const items = useCartItems(slug);
  const cart = useCart(slug, items);
  if (!items.length) {
    return <Missing title="Your cart is empty">Add a product before you go to checkout.</Missing>;
  }
  return (
    <Wide className="pt-8 sm:pt-12">
      <title>Checkout</title>
      <h1 className="text-3xl sm:text-5xl">Checkout</h1>
      {cart.data ? (
        <Form cart={cart.data} updating={cart.isPlaceholderData} />
      ) : cart.isError ? (
        <Failed error={cart.error} retry={() => void cart.refetch()} what="your cart" />
      ) : (
        <Loading label="Loading checkout">
          <Skeleton className="mt-6 h-72" />
        </Loading>
      )}
    </Wide>
  );
}

const RESULTS = [
  ['approve', 'Approve the payment', 'The order is placed and marked as paid.'],
  ['decline', 'Decline the payment', 'Nothing is ordered and no stock is held.'],
] as const;

function Form({ cart, updating }: { cart: Cart; updating: boolean }) {
  const slug = useStoreSlug();
  const navigate = useNavigate();
  const items = useCartItems(slug);
  const [payment, setPayment] = useState<'approve' | 'decline'>('approve');
  const sold = cart.lines.filter((line) => line.state !== 'gone');
  useTrack(slug, 'InitiateCheckout', sold.length ? 'open' : null, {
    items: sold.map(({ sku, quantity }) => ({ sku, quantity })),
  });
  const session = useQuery({ queryKey: SESSION_KEY, queryFn: loadSession, staleTime: Infinity });
  /** Orders need a workspace of the visitor's own. */
  const needsCopy = !session.data || session.data.demo === 'shared';
  const open = useMutation({
    mutationFn: () => post<Session>('/demo/sessions'),
    onSuccess: (result) => {
      queryClient.setQueryData(SESSION_KEY, result);
      flush(slug);
    },
  });
  const order = useCommand<Checkout>({
    path: `/public/stores/${slug}/checkout`,
    extra: () => orderTracking(slug),
    onSuccess: async ({ receiptToken, purchaseEvent }) => {
      // The one place that reports a purchase, so opening the receipt again never does.
      if (purchaseEvent) track(slug, 'Purchase', {}, purchaseEvent);
      await navigate(`/shop/${slug}/order/${receiptToken}`, { replace: true });
      emptyCart(slug);
    },
  });
  const error = open.error ?? order.error;
  const ended = error instanceof ApiError && error.status === 401;
  const busy = open.isPending || order.isPending;

  const submit = async () => {
    try {
      if (needsCopy) await open.mutateAsync();
    } catch {
      return; // Shown above the button.
    }
    order.mutate({ items, expectedTotalMinor: cart.totalMinor, payment });
  };

  return (
    <form
      className="mt-6 grid items-start gap-x-16 gap-y-8 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="space-y-8">
        <section>
          <h2 className="text-xl">No details needed</h2>
          <p className="mt-1.5 max-w-[58ch] text-muted">
            This demo never asks for a name, an address or a card. The order goes to an invented
            shopper.
          </p>
        </section>
        <fieldset>
          <legend className="text-xl font-semibold tracking-[-0.02em]">Simulated payment</legend>
          <p className="mt-1.5 text-muted">Choose how the pretend bank answers.</p>
          <div className="mt-3.5 border-t border-rule">
            {RESULTS.map(([value, label, text]) => (
              <label
                key={value}
                className="flex cursor-pointer items-start gap-4 border-b border-rule py-4"
              >
                <input
                  type="radio"
                  name="payment"
                  className="mt-1 size-5 accent-brand"
                  checked={payment === value}
                  onChange={() => setPayment(value)}
                />
                <span>
                  <span className="block font-semibold">{label}</span>
                  <span className="block text-muted">{text}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <section aria-label="Summary" className="bg-[#eef3f3] p-5 sm:p-7">
        <ul className="mb-4 space-y-1.5 border-b border-rule pb-4">
          {cart.lines.map((line) => (
            <li key={line.sku} className="flex justify-between gap-4">
              <span>
                <span className="tabular-nums">{line.quantity} ×</span> {line.title}
              </span>
              <span className="tabular-nums">{money(line.lineMinor, cart.store.currency)}</span>
            </li>
          ))}
        </ul>
        <Totals totals={{ ...cart, currency: cart.store.currency }} />
        <div className="mt-5 space-y-4">
          {error && (
            <Notice>
              {ended
                ? 'Your demo copy has ended. Place the order again to open a new one.'
                : error.message}
            </Notice>
          )}
          {cart.ready ? (
            <button
              type="submit"
              className="buy w-full"
              disabled={busy || updating || session.isPending}
            >
              {open.isPending
                ? 'Opening your demo copy…'
                : order.isPending
                  ? 'Placing order…'
                  : 'Place order'}
            </button>
          ) : (
            <Notice>
              {plural(cart.lines.filter((line) => line.state !== 'ok').length, 'product')} cannot be
              ordered as chosen.{' '}
              <Link to={`/shop/${slug}/cart`} className="inline-block py-2 font-semibold underline">
                Change your cart
              </Link>
            </Notice>
          )}
          {needsCopy && !session.isPending && (
            <p className="text-[15px] text-muted">
              Your first order opens a private copy of the shop and its back office. It takes a
              moment, and it is deleted when your visit ends.
            </p>
          )}
        </div>
      </section>
    </form>
  );
}
