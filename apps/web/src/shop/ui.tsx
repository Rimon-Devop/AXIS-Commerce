import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import type { Currency } from '@axis/commerce-domain';
import { money } from '../format';
import { sized, sourceSet } from '../ui/picture';

export const useStoreSlug = () => useParams().storeSlug ?? '';
export const Wide = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <div className={`mx-auto max-w-[1320px] px-4 sm:px-8 ${className}`}>{children}</div>
);

type Image = { src: string; alt: string } | null;

/** A square product picture on the shop's own mist. */
export function Picture({
  image,
  title,
  sizes,
  eager = false,
  className = '',
}: {
  image: Image;
  title: string;
  sizes: string;
  eager?: boolean;
  className?: string;
}) {
  if (!image) {
    return (
      <span
        aria-hidden
        className={`flex aspect-square items-end bg-[#c9d5d6] p-[8%] text-lg leading-tight font-semibold text-ink ${className}`}
      >
        {title}
      </span>
    );
  }
  return (
    <img
      src={image.src}
      srcSet={sourceSet(image.src)}
      sizes={sizes}
      alt={image.alt}
      width={960}
      height={960}
      loading={eager ? 'eager' : 'lazy'}
      className={`aspect-square w-full bg-[#c9d5d6] object-cover ${className}`}
    />
  );
}

/** Small picture beside a name, so it needs no description of its own. */
export const Thumb = ({ image }: { image: Image }) =>
  image ? (
    <img
      src={sized(image.src, 's')}
      alt=""
      width={80}
      height={80}
      className="size-20 shrink-0 bg-[#c9d5d6] object-cover"
    />
  ) : (
    <span aria-hidden className="size-20 shrink-0 bg-[#c9d5d6]" />
  );

export function Totals({
  totals,
}: {
  totals: {
    currency: Currency;
    merchandiseMinor: number;
    discountMinor?: number;
    shippingMinor: number;
    taxMinor: number;
    totalMinor: number;
  };
}) {
  const rows: [string, number][] = [
    ['Products', totals.merchandiseMinor],
    ...(totals.discountMinor ? [['Discount', 0 - totals.discountMinor] as [string, number]] : []),
    ['Shipping', totals.shippingMinor],
    ['Tax (flat demo rate)', totals.taxMinor],
  ];
  return (
    <dl className="tabular-nums">
      {rows.map(([label, amount]) => (
        <div key={label} className="flex justify-between gap-4 py-1">
          <dt className="text-muted">{label}</dt>
          <dd>{money(amount, totals.currency)}</dd>
        </div>
      ))}
      <div className="mt-2 flex justify-between gap-4 border-t border-rule pt-3 text-xl font-semibold">
        <dt>Total</dt>
        <dd>{money(totals.totalMinor, totals.currency)}</dd>
      </div>
    </dl>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="border-l-4 border-negative bg-negative-tint px-4 py-3 text-negative">
      {children}
    </p>
  );
}

/** Also stands for shops and receipts that do not exist. */
export function Missing({
  title = 'This page does not exist',
  children = 'The address may be wrong, or the product is no longer sold.',
}: {
  title?: string;
  children?: ReactNode;
}) {
  return (
    <Wide className="py-16 sm:py-24">
      <title>{title}</title>
      <h1 className="text-3xl sm:text-4xl">{title}</h1>
      <p className="mt-3 max-w-prose text-muted">{children}</p>
      <Link to={`/shop/${useStoreSlug()}`} className="buy mt-7">
        See all products
      </Link>
    </Wide>
  );
}
