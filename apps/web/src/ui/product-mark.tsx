import { Coffee, Hammer, Lamp, Package, Shirt, TreePine, type LucideIcon } from 'lucide-react';

/** A quiet sign for the category. There are no product photos in the demo. */
const MARKS: Record<string, [LucideIcon, string]> = {
  Tableware: [Coffee, 'bg-[#cfdcd9]'],
  Textiles: [Shirt, 'bg-[#e4dacf]'],
  Wood: [TreePine, 'bg-[#e6d3b6]'],
  Hardware: [Hammer, 'bg-[#d8dbe0]'],
  Home: [Lamp, 'bg-[#efe4bd]'],
};

export function ProductMark({ category }: { category: string }) {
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
