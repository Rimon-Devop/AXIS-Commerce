interface Levels {
  available: number;
  reserved: number;
  reorderPoint: number;
}

/** Available stock from zero, then reserved, with the reorder point marked. */
export function StockLine({ item, scale }: { item: Levels; scale: number }) {
  const width = (value: number) => (value / scale) * 100;
  return (
    <svg viewBox="0 0 100 16" preserveAspectRatio="none" className="h-4 w-full" aria-hidden>
      <path d="M0 12.5H100" stroke="var(--color-rule)" vectorEffect="non-scaling-stroke" />
      <rect y="4" width={width(item.available)} height="8" fill="var(--color-series)" />
      <rect
        x={width(item.available) + (item.available ? 0.6 : 0)}
        y="4"
        width={width(item.reserved)}
        height="8"
        fill="var(--color-reserved)"
      />
      <path
        d={`M${width(item.reorderPoint)} 0V16`}
        stroke="var(--color-ink)"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function StockLegend({ className = '' }: { className?: string }) {
  return (
    <p className={`flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted ${className}`}>
      <span>
        <i className="mr-1.5 inline-block size-2 rounded-full bg-series" />
        Available
      </span>
      <span>
        <i className="mr-1.5 inline-block size-2 rounded-full bg-reserved" />
        Reserved
      </span>
      <span>
        <i className="mr-1.5 inline-block h-3 w-[1.5px] bg-ink align-[-2px]" />
        Reorder point
      </span>
    </p>
  );
}
