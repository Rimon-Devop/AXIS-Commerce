import { useQuery } from '@tanstack/react-query';
import { Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import type { ShopProduct, ShopVariant } from '@axis/contracts';
import { get } from '../api';
import { money } from '../format';
import { useParamsState } from '../ui/filters';
import { isMissing } from '../ui/missing';
import { Failed, Loading, Skeleton } from '../ui/states';
import { MAX_LINES, setQuantity, useCartItems } from './cart';
import { track, useTrack } from './tracking';
import { Missing, Notice, Picture, useStoreSlug, Wide } from './ui';

export default function ShopProductPage() {
  const slug = useStoreSlug();
  const { productSlug = '' } = useParams();
  const product = useQuery({
    queryKey: ['shop', slug, 'product', productSlug],
    queryFn: () =>
      get<ShopProduct>(`/public/stores/${slug}/products/${encodeURIComponent(productSlug)}`),
  });
  if (isMissing(product.error)) return <Missing />;
  if (product.isError && !product.data) {
    return (
      <Wide className="py-12">
        <Failed error={product.error} retry={() => void product.refetch()} what="this product" />
      </Wide>
    );
  }
  if (!product.data) {
    return (
      <Wide className="py-8">
        <Loading label="Loading product">
          <div className="grid gap-10 md:grid-cols-2">
            <Skeleton className="aspect-square" />
            <Skeleton className="h-72" />
          </div>
        </Loading>
      </Wide>
    );
  }
  return <Product key={productSlug} product={product.data} />;
}

const STOCK = { in: 'In stock', low: 'Only a few left', out: 'Sold out' } as const;

function Product({ product }: { product: ShopProduct }) {
  const slug = useStoreSlug();
  const { get: param, update } = useParamsState();
  const variant = (product.variants.find((item) => item.sku === param('variant')) ??
    product.variants.find((item) => item.stock !== 'out') ??
    product.variants[0]) as ShopVariant;
  useTrack(slug, 'ViewContent', product.slug, { items: [{ sku: variant.sku, quantity: 1 }] });
  return (
    <Wide className="pt-5 sm:pt-8">
      <title>{`${product.title} · ${product.store.name}`}</title>
      <nav aria-label="Breadcrumb">
        <Link
          to={`/shop/${slug}?category=${encodeURIComponent(product.category)}`}
          className="link inline-flex min-h-11 items-center"
        >
          {product.category}
        </Link>
      </nav>
      <div className="mt-2 grid items-start gap-x-14 gap-y-7 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Picture
          image={variant.image}
          title={product.title}
          eager
          sizes="(min-width: 1320px) 690px, (min-width: 900px) 53vw, 100vw"
        />
        <div className="md:py-6">
          <h1 className="text-[clamp(32px,4vw,52px)] leading-[1.04] text-balance">
            {product.title}
          </h1>
          <p className="mt-3 text-2xl tabular-nums">
            {money(variant.priceMinor, product.store.currency)}
          </p>
          {product.description && (
            <p className="mt-5 max-w-[46ch] text-pretty">{product.description}</p>
          )}
          {product.variants.length > 1 && (
            <fieldset className="mt-7">
              <legend className="font-semibold">Choose one</legend>
              <div className="mt-2.5 flex flex-wrap gap-2.5">
                {product.variants.map((item) => (
                  <label
                    key={item.sku}
                    className="eases inline-flex min-h-12 cursor-pointer items-center border border-field px-5 has-checked:border-ink has-checked:bg-ink has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand"
                  >
                    <input
                      type="radio"
                      name="variant"
                      className="sr-only"
                      checked={item.sku === variant.sku}
                      onChange={() => update({ variant: item.sku })}
                    />
                    {item.label ?? item.sku}
                    {item.stock === 'out' && ', sold out'}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <AddToCart key={variant.sku} variant={variant} />
        </div>
      </div>
    </Wide>
  );
}

function AddToCart({ variant }: { variant: ShopVariant }) {
  const slug = useStoreSlug();
  const items = useCartItems(slug);
  const [quantity, setAmount] = useState(1);
  const [added, setAdded] = useState(false);
  const inCart = items.find((item) => item.sku === variant.sku)?.quantity ?? 0;
  const left = Math.max(0, variant.maxQuantity - inCart);
  const full = !inCart && items.length >= MAX_LINES;
  const amount = Math.min(quantity, Math.max(1, left));
  const step = 'grid size-[52px] place-items-center disabled:opacity-35';
  return (
    <div className="mt-7">
      <p className={variant.stock === 'out' ? 'font-semibold text-negative' : 'text-muted'}>
        {STOCK[variant.stock]}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {left > 0 && !full && (
          <div
            role="group"
            aria-label="Quantity"
            className="inline-flex items-center rounded-full border border-field"
          >
            <button
              type="button"
              aria-label="One less"
              className={step}
              disabled={amount <= 1}
              onClick={() => setAmount(amount - 1)}
            >
              <Minus size={17} aria-hidden />
            </button>
            <output className="min-w-7 text-center font-semibold tabular-nums">{amount}</output>
            <button
              type="button"
              aria-label="One more"
              className={step}
              disabled={amount >= left}
              onClick={() => setAmount(amount + 1)}
            >
              <Plus size={17} aria-hidden />
            </button>
          </div>
        )}
        <button
          type="button"
          className="buy flex-1 sm:max-w-72"
          disabled={left === 0 || full}
          onClick={() => {
            setQuantity(slug, variant.sku, inCart + amount);
            track(slug, 'AddToCart', { items: [{ sku: variant.sku, quantity: amount }] });
            setAmount(1);
            setAdded(true);
          }}
        >
          {variant.stock === 'out' ? 'Sold out' : 'Add to cart'}
        </button>
      </div>
      <p role="status" className="mt-3.5 min-h-12">
        {inCart > 0 && (
          <>
            {added ? 'Added. ' : ''}
            {inCart} in your cart{left === 0 && ', the most one order can take'}.{' '}
            <Link to={`/shop/${slug}/cart`} className="link inline-block py-2.5 font-semibold">
              Go to cart
            </Link>
          </>
        )}
      </p>
      {full && <Notice>Your cart holds {MAX_LINES} products. Remove one to add this.</Notice>}
    </div>
  );
}
