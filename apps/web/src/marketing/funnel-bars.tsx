import type { Funnel } from '@axis/contracts';
import { count, percent } from '../format';

/** Length is the number of visits that got this far. */
export function FunnelBars({ steps, full = false }: { steps: Funnel['steps']; full?: boolean }) {
  const all = steps[0]?.visits ?? 0;
  return (
    <ol className={`px-4 pb-4 sm:px-5 sm:pb-5 ${full ? 'space-y-4' : 'space-y-3'}`}>
      {steps.map(({ name, visits, events }, i) => {
        const before = steps[i - 1]?.visits;
        return (
          <li key={name}>
            <p className="flex items-baseline justify-between gap-3">
              <span className="font-medium">{name}</span>
              <span className="tabular-nums">
                {count(visits)}
                {full && <span className="text-muted"> of {count(all)} visits</span>}
              </span>
            </p>
            <span
              aria-hidden
              className={`mt-1 block rounded-r bg-series ${full ? 'h-5' : 'h-2'} ${visits ? 'min-w-0.5' : ''}`}
              style={{ width: `${all ? (visits / all) * 100 : 0}%` }}
            />
            {full && (
              <p className="mt-1 text-[13px] text-muted">
                {count(events)} delivered {events === 1 ? 'event' : 'events'}
                {before ? `, ${percent(visits / before)} of the visits before` : ''}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
