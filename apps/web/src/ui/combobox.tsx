import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { get } from '../api';

interface Props<T> {
  label: string;
  placeholder: string;
  path: string;
  params: Record<string, string>;
  /** Shown while nothing is typed. Empty for pickers that add to a list. */
  selected?: string;
  render: (item: T) => ReactNode;
  onPick: (item: T) => void;
  error?: string | undefined;
  ref?: React.Ref<HTMLInputElement>;
}

/** Type to search on the server, choose with the mouse or the arrow keys. */
export function Combobox<T extends { id: string }>(props: Props<T>) {
  const { label, placeholder, path, params, selected = '', render, onPick, error, ref } = props;
  const [text, setText] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery((text ?? '').trim()), 200);
    return () => window.clearTimeout(timer);
  }, [text]);
  const results = useQuery({
    queryKey: ['options', path, params, query],
    queryFn: () => get<{ items: T[] }>(path, { ...params, q: query }),
    enabled: open,
    placeholderData: keepPreviousData,
  });
  const items = results.data?.items ?? [];
  // The list still belongs to an earlier text. Choosing from it could pick the wrong thing.
  const stale = results.isPlaceholderData || (text ?? '').trim() !== query;
  const pick = (item: T) => {
    onPick(item);
    setText(null);
    setOpen(false);
    setActive(0);
  };
  const close = () => {
    setOpen(false);
    setText(null);
  };
  const showing = open && items.length > 0;
  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1.5 block font-medium">
        {label}
      </label>
      <Search
        size={16}
        aria-hidden
        className="absolute left-3 mt-[12px] text-muted max-sm:mt-3.5"
      />
      <input
        ref={ref}
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={showing}
        aria-controls={showing ? `${id}-list` : undefined}
        aria-activedescendant={showing && items[active] ? `${id}-${active}` : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        placeholder={placeholder}
        maxLength={60}
        className="field pl-9 placeholder:text-muted"
        value={text ?? selected}
        onFocus={(event) => event.target.select()}
        onClick={() => setOpen(true)}
        onChange={(event) => {
          setText(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onBlur={close}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && open) {
            // Closes the list, not a dialog around it.
            event.preventDefault();
            event.stopPropagation();
            close();
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) return setOpen(true);
            const step = event.key === 'ArrowDown' ? 1 : items.length - 1;
            setActive((active + step) % Math.max(items.length, 1));
          }
          if (event.key === 'Enter') {
            // Never submits the form around it.
            event.preventDefault();
            const item = items[active];
            if (showing && item && !stale) pick(item);
          }
        }}
      />
      {error && (
        <p id={`${id}-error`} className="mt-1 text-[13px] text-negative">
          {error}
        </p>
      )}
      <p role="status" className="sr-only">
        {open && !stale && results.data && `${items.length} results`}
      </p>
      {open && !showing && !stale && !results.isPending && (
        <p className="absolute z-20 mt-1.5 w-full rounded-control border border-rule bg-panel p-3 text-muted">
          {results.isError ? results.error.message : 'No match. Try a shorter search.'}
        </p>
      )}
      {showing && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          aria-busy={stale}
          className="absolute z-20 mt-1.5 max-h-72 w-full overflow-y-auto rounded-control border border-rule bg-panel py-1 shadow-[0_8px_24px_rgb(22_27_34/0.14)] aria-busy:pointer-events-none"
        >
          {items.map((item, index) => (
            <li
              key={item.id}
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === active}
              ref={(element) => {
                if (index === active) element?.scrollIntoView({ block: 'nearest' });
              }}
              className={`flex min-h-11 cursor-pointer items-center px-3 py-1.5 ${index === active ? 'bg-brand-tint' : ''}`}
              // Keeps focus in the field, so blur does not close the list first.
              onPointerDown={(event) => event.preventDefault()}
              onPointerMove={() => setActive(index)}
              onClick={() => pick(item)}
            >
              {render(item)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
