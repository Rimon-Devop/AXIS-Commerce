import { Info } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Comparison } from '@axis/contracts';
import { change, shortDay } from '../format';
import { Popup } from './popup';

const TONE = { up: 'text-positive', down: 'text-negative' } as const;

/** A relative change in words, colour and sign. */
export function Change({ ratio, neutral = false }: { ratio: number; neutral?: boolean }) {
  const tone = neutral || ratio === 0 ? '' : TONE[ratio > 0 ? 'up' : 'down'];
  return <span className={`font-semibold ${tone}`}>{change(ratio)}</span>;
}

interface DeltaProps {
  ratio: number | null;
  against: string;
  comparison: Comparison;
  /** For figures where more is neither good nor bad. */
  neutral?: boolean;
}
/** Says why there is nothing to compare with, instead of showing a misleading change. */
export function Delta({ ratio, against, comparison, neutral = false }: DeltaProps) {
  if (comparison.coverage !== 'complete') {
    return (
      <span className="text-muted">
        No comparison
        {comparison.recordsFrom && `, records start ${shortDay(comparison.recordsFrom)}`}
      </span>
    );
  }
  if (ratio === null) return <span className="text-muted">None in {against}</span>;
  return (
    <span className="text-muted">
      <Change ratio={ratio} neutral={neutral} />{' '}
      <span className="sr-only sm:not-sr-only">vs {against}</span>
    </span>
  );
}

/** The definition of a figure, behind a small button beside its name. */
export function Explain({
  term,
  alignEnd = false,
  children,
}: {
  term: string;
  /** Keeps the panel on screen for the last column. */
  alignEnd?: boolean | undefined;
  children: ReactNode;
}) {
  return (
    <Popup
      label={`${term} explained`}
      triggerLabel={`What ${term.toLowerCase()} means`}
      trigger={<Info size={14} aria-hidden />}
      triggerClass="grid size-6 place-items-center rounded-full hover:text-ink"
      panelClass={`w-60 p-3 text-[13px] whitespace-normal ${alignEnd ? 'right-0' : 'left-0 max-sm:-left-16'}`}
    >
      {() => children}
    </Popup>
  );
}
