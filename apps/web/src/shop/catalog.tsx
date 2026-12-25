import { Link } from 'react-router';
import type { CatalogProduct } from '@axis/contracts';
import { money, plural } from '../format';
import { useParamsState } from '../ui/filters';
import { Loading, Skeleton } from '../ui/states';
import { useCatalog } from './catalog-query';
import { Picture, useStoreSlug, Wide } from './ui';

export default function ShopPage() {
  const slug = useStoreSlug();
  const catalog = useCatalog(slug);
  const { get: param, update } = useParamsState();
  const { categories = [], products = [], store } = catalog.data ?? {};
  const category = categories.find((name) => name === param('category'));
  const shown = category ? products.filter((item) => item.category === category) : products;

  return (
    <>
      <title>{store?.name ?? 'Shop'}</title>
      <section className="relative overflow-hidden bg-[#b9c7c8]">
        <img
          src="/shop/hero.webp"
          srcSet="/shop/hero-m.webp 1200w, /shop/hero.webp 2400w"
          sizes="(min-width: 700px) 100vw, 200vw"
          alt="Two stoneware mugs, a glass carafe, a beeswax candle, folded linen and a serving bowl on an oak board."
          width={2400}
          height={1040}
          fetchPriority="high"
          className="w-full object-cover object-[78%_100%] max-sm:h-72 sm:h-[clamp(380px,40vw,600px)]"
        />
        <div className="sm:absolute sm:inset-0 sm:flex sm:items-center">
          <Wide className="w-full max-sm:pt-6 max-sm:pb-8">
            <h1 className="max-w-[9.5ch] text-[clamp(40px,5.6vw,84px)] leading-[0.98] text-balance">
              Plain things, made to be used
            </h1>
            <p className="mt-4 max-w-[30ch] text-lg leading-snug sm:mt-6 sm:text-xl">
              Stoneware, linen, wood and metal for the table and the hall.
            </p>
          </Wide>
        </div>
      </section>

      <Wide className="pt-9 sm:pt-12">
        <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3">
          <h2 className="text-2xl sm:text-3xl">{category ?? 'All products'}</h2>
          <div
            role="group"
            aria-label="Category"
            className="-mx-4 flex gap-5 overflow-x-auto px-4 sm:mx-0 sm:px-0"
          >
            {[undefined, ...categories].map((name) => (
              <button
                key={name ?? ''}
                type="button"
                aria-pressed={name === category}
                onClick={() => update({ category: name })}
                className="eases min-h-11 border-b-2 border-transparent whitespace-nowrap text-muted hover:text-ink aria-pressed:border-ink aria-pressed:font-semibold aria-pressed:text-ink"
              >
                {name ?? 'All'}
              </button>
            ))}
          </div>
        </div>
        {catalog.data ? (
          <>
            <p className="sr-only" role="status">
              {plural(shown.length, 'product')}
            </p>
            <ul className="mt-6 grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-5 sm:gap-y-11 md:grid-cols-3 lg:grid-cols-4">
              {shown.map((product, index) => (
                <Card key={product.slug} product={product} eager={index < 4} />
              ))}
            </ul>
          </>
        ) : (
          <Loading label="Loading products">
            <div className="mt-6 grid grid-cols-2 gap-5 md:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="aspect-square" />
              ))}
            </div>
          </Loading>
        )}
      </Wide>
    </>
  );

  function Card({ product, eager }: { product: CatalogProduct; eager: boolean }) {
    const currency = store?.currency ?? 'USD';
    const from = product.minPriceMinor !== product.maxPriceMinor;
    const note =
      product.stock === 'out' ? 'Sold out' : product.stock === 'low' ? 'Only a few left' : null;
    return (
      <li className="group relative">
        <Picture
          image={product.image}
          title={product.title}
          eager={eager}
          sizes="(min-width: 1180px) 310px, (min-width: 900px) 33vw, 50vw"
          className={product.stock === 'out' ? 'opacity-55' : ''}
        />
        <div className="mt-3 flex-wrap justify-between gap-x-4 sm:flex">
          <h3 className="font-semibold">
            <Link
              to={`/shop/${slug}/products/${product.slug}`}
              className="group-hover:underline after:absolute after:inset-0"
            >
              {product.title}
            </Link>
          </h3>
          <p className="whitespace-nowrap tabular-nums">
            {from && 'from '}
            {money(product.minPriceMinor, currency)}
          </p>
        </div>
        <p className="text-[15px] text-muted">
          {[product.options.join(' or '), note].filter(Boolean).join('. ')}
        </p>
      </li>
    );
  }
}
