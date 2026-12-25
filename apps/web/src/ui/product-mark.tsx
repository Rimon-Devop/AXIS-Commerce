import { sized } from './picture';
import { Coffee, Hammer, Lamp, Package, Shirt, TreePine, type LucideIcon } from 'lucide-react';

/** Stands in for products without a picture. */
const MARKS: Record<string, [LucideIcon, string]> = {
  Tableware: [Coffee, 'bg-[#cfdcd9]'],
  Textiles: [Shirt, 'bg-[#e4dacf]'],
  Wood: [TreePine, 'bg-[#e6d3b6]'],
  Hardware: [Hammer, 'bg-[#d8dbe0]'],
  Home: [Lamp, 'bg-[#efe4bd]'],
};

/** The picture of a product, or a quiet sign for its category. The name stands beside it. */
export function ProductMark({ category, image }: { category: string; image: string | null }) {
  if (image) {
    return (
      <img
        src={sized(image, 's')}
        alt=""
        width={36}
        height={36}
        loading="lazy"
        className="size-9 shrink-0 rounded-md bg-neutral-tint object-cover"
      />
    );
  }
  const [Icon, tint] = MARKS[category] ?? [Package, 'bg-neutral-tint'];
  return (
    <span
      aria-hidden
      className={`grid size-9 shrink-0 place-items-center rounded-md text-ink/80 ${tint}`}
    >
      <Icon size={18} strokeWidth={1.75} />
    </span>
  );
}
