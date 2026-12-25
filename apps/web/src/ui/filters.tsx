import { ChevronDown, Search, SlidersHorizontal, Store as StoreIcon } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import type { Store, Workspace } from '@axis/contracts';
import { count } from '../format';
import { Modal } from './modal';

type Changes = Record<string, string | undefined>;

/** Filters live in the address bar, so links, reload and Back all work. */
export function useParamsState() {
  const [params, setParams] = useSearchParams();
  const update = (changes: Changes) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        // Any change starts again from the first page.
        for (const [name, value] of Object.entries({ page: undefined, ...changes })) {
          if (value) next.set(name, value);
          else next.delete(name);
        }
        return next;
      },
      { preventScrollReset: true },
    );
  return { params, get: (name: string) => params.get(name) ?? undefined, update };
}

export const pickStore = (workspace: Workspace, slug: string | null | undefined) =>
  workspace.stores.find((store) => store.slug === slug) ??
  workspace.stores.find((store) => store.slug === workspace.defaultStore) ??
  workspace.stores[0];

interface SelectProps {
  label: string;
  icon: LucideIcon;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  /** Highlights a filter that is in use. */
  set?: boolean;
  className?: string;
}
export function Select(props: SelectProps) {
  const { label, icon: Icon, value, options, onChange, set, className = '' } = props;
  return (
    <div className={`relative ${set ? 'text-brand-strong' : ''} ${className}`}>
      <Icon
        size={15}
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
      />
      <select
        aria-label={label}
        className={`control w-full appearance-none pr-8 pl-8.5 text-ellipsis ${set ? 'control-set' : ''}`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        size={15}
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2"
      />
    </div>
  );
}

export function StorePicker({
  stores,
  value,
  onChange,
  className = 'max-sm:flex-1',
}: {
  stores: Store[];
  value: string;
  onChange: (slug: string) => void;
  className?: string;
}) {
  return (
    <Select
      label="Store"
      icon={StoreIcon}
      className={className}
      value={value}
      options={stores.map((store) => ({ value: store.slug, label: store.name }))}
      onChange={onChange}
    />
  );
}

/** Searches shortly after typing stops, or at once with Enter. */
export function SearchBox({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string | undefined) => void;
}) {
  const [text, setText] = useState(value);
  const [sent, setSent] = useState(value);
  const [known, setKnown] = useState(value);
  // The address changed from outside, for example with Back or Clear.
  if (value !== known) {
    setKnown(value);
    if (value !== sent) {
      setText(value);
      setSent(value);
    }
  }
  const search = (next: string) => {
    if (next === sent) return;
    setSent(next);
    onChange(next || undefined);
  };
  const latest = useRef(search);
  useEffect(() => {
    latest.current = search;
  });
  useEffect(() => {
    const timer = window.setTimeout(() => latest.current(text.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [text]);
  return (
    <form
      role="search"
      className="relative min-w-0 flex-1 sm:max-w-xs sm:basis-56"
      onSubmit={(event) => {
        event.preventDefault();
        search(text.trim());
      }}
    >
      <Search
        size={16}
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
      />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        maxLength={60}
        className="field pl-9 placeholder:text-muted"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
    </form>
  );
}

/** Filters in a row on wide screens, behind one button on phones. */
export function FilterBar({
  search,
  children,
  active,
  onClear,
  aside,
}: {
  search: ReactNode;
  children: ReactNode;
  /** How many filters are in use, not counting the search. */
  active: number;
  onClear: () => void;
  aside?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3 sm:px-5">
      {search}
      <div className="hidden flex-wrap gap-2 sm:flex">
        {children}
        {active > 0 && (
          <button type="button" className="link px-1.5" onClick={onClear}>
            Clear filters
          </button>
        )}
      </div>
      <button
        type="button"
        className={`control sm:hidden ${active ? 'control-set' : ''}`}
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal size={15} aria-hidden />
        Filters{active > 0 && ` (${active})`}
      </button>
      {aside && <div className="ml-auto max-xl:hidden">{aside}</div>}
      {open && (
        <Modal title="Filters" onClose={() => setOpen(false)}>
          <div className="grid min-h-72 content-start gap-2.5 [&_.control]:w-full [&_.control]:justify-start">
            {children}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" className="control" disabled={!active} onClick={onClear}>
              Clear filters
            </button>
            <button
              type="button"
              className="control control-primary"
              onClick={() => setOpen(false)}
            >
              Show results
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export const PAGE_SIZE = 25;
export function Pager({
  page,
  total,
  noun,
  onPage,
}: {
  page: number;
  total: number;
  noun: string;
  onPage: (page: number) => void;
}) {
  const first = (page - 1) * PAGE_SIZE + 1;
  const last = Math.min(page * PAGE_SIZE, total);
  return (
    <nav
      aria-label="Pages"
      className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 sm:px-5"
    >
      <p className="text-muted" aria-live="polite">
        {count(first)}–{count(last)} of {count(total)} {noun}
      </p>
      {total > PAGE_SIZE && (
        <div className="flex gap-2">
          <button
            type="button"
            className="control control-small"
            disabled={page <= 1}
            onClick={() => onPage(page - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            className="control control-small"
            disabled={last >= total}
            onClick={() => onPage(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </nav>
  );
}

export const readPage = (value: string | undefined) => {
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1;
};
/** Ignores a value that is not one of the choices, such as a mistyped address. */
export const oneOf = <T extends string>(value: string | undefined, choices: readonly T[]) =>
  choices.find((choice) => choice === value);
