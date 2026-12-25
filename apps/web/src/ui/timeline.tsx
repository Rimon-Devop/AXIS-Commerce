import { dateTime } from '../format';

interface Entry {
  id: string;
  summary: string;
  actor: string;
  at: string;
}
/** Events on one line of time, newest first. */
export function Timeline({ entries, timezone }: { entries: Entry[]; timezone: string }) {
  return (
    <ol className="px-4 pt-1 pb-5 sm:px-5">
      {entries.map((entry) => (
        <li key={entry.id} className="group relative pb-4 pl-6 last:pb-0">
          <span
            aria-hidden
            className="absolute top-2 bottom-0 left-1 w-px bg-rule group-first:top-2.5 group-last:bottom-auto group-last:h-1.5"
          />
          <span
            aria-hidden
            className="absolute top-2.5 left-0 h-0.5 w-3 bg-rule group-first:bg-brand"
          />
          <p className="break-words">{entry.summary}</p>
          <p className="text-[12.5px] text-muted">
            {dateTime(entry.at, timezone)}, {entry.actor}
          </p>
        </li>
      ))}
    </ol>
  );
}
