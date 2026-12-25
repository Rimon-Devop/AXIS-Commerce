import '@fontsource-variable/familjen-grotesk';
import { ShoppingBag } from 'lucide-react';
import { useState } from 'react';
import { Link, Outlet, ScrollRestoration, useLocation } from 'react-router';
import { plural } from '../format';
import { isMissing } from '../ui/missing';
import { Failed } from '../ui/states';
import { useCartItems } from './cart';
import { useCatalog } from './catalog-query';
import { ConsentBar, ConsentDialog } from './consent';
import { pageOf, useTrack } from './tracking';
import { useStoreSlug, Wide } from './ui';

export default function ShopLayout() {
  const slug = useStoreSlug();
  const catalog = useCatalog(slug);
  const items = useCartItems(slug);
  const [choosing, setChoosing] = useState(false);
  const inCart = items.reduce((sum, item) => sum + item.quantity, 0);
  const missing = isMissing(catalog.error);
  const name = catalog.data?.store.name;
  const { pathname } = useLocation();
  useTrack(slug, 'PageView', name ? pathname : null, { page: pageOf(pathname) });

  return (
    <div className="shop flex flex-col">
      <ScrollRestoration />
      <a
        href="#main"
        className="sr-only z-50 bg-white px-4 py-3 font-semibold focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <p className="bg-ink px-4 py-2 text-center text-[15px] text-white">
        Demo shop. Invented products, no real money.
      </p>
      {!missing && (
        <header className="border-b border-line">
          <Wide className="flex min-h-17 items-center justify-between gap-4">
            <Link
              to={`/shop/${slug}`}
              className="py-2 text-2xl font-semibold tracking-[-0.03em] whitespace-nowrap"
            >
              {name ?? ' '}
            </Link>
            <Link
              to={`/shop/${slug}/cart`}
              className="-mr-2 inline-flex min-h-11 items-center gap-2 px-2 font-semibold"
            >
              <ShoppingBag size={20} strokeWidth={1.9} aria-hidden />
              Cart
              {inCart > 0 && (
                <span className="grid h-6 min-w-6 place-items-center rounded-full bg-[#f0b94f] px-1.5 text-sm tabular-nums">
                  {inCart}
                  <span className="sr-only"> {plural(inCart, 'product').replace(/^\S+ /, '')}</span>
                </span>
              )}
            </Link>
          </Wide>
        </header>
      )}
      <main id="main" tabIndex={-1} className="min-h-[calc(100dvh-7rem)] flex-1 outline-none">
        {missing ? (
          <Wide className="py-24">
            <title>Shop not found</title>
            <h1 className="text-4xl">This shop does not exist</h1>
            <p className="mt-3 text-muted">Check the address and try again.</p>
          </Wide>
        ) : catalog.isError && !catalog.data ? (
          <Wide className="py-16">
            <Failed error={catalog.error} retry={() => void catalog.refetch()} what="the shop" />
          </Wide>
        ) : (
          <Outlet />
        )}
      </main>
      {!missing && (
        <footer className="mt-20 bg-[#dfe7e7] py-10">
          <Wide className="flex flex-wrap items-start justify-between gap-x-10 gap-y-5">
            <p className="max-w-[52ch] text-muted">
              {name ?? 'This'} is an invented brand. Its shop shows how an online order reaches the
              people who pack it.
            </p>
            <div className="flex flex-wrap gap-x-7">
              <button
                type="button"
                className="link inline-flex min-h-11 items-center"
                onClick={() => setChoosing(true)}
              >
                Privacy choices
              </button>
              <Link to="/app" className="link inline-flex min-h-11 items-center">
                Open AXIS
              </Link>
            </div>
          </Wide>
        </footer>
      )}
      {!missing && <ConsentBar onChoose={() => setChoosing(true)} />}
      {choosing && <ConsentDialog onClose={() => setChoosing(false)} />}
    </div>
  );
}
