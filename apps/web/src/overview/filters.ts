import { useSearchParams } from 'react-router';
import { addDays, countDays, isDayKey } from '@axis/commerce-domain';
import type { OrdersQuery, Store, Workspace } from '@axis/contracts';

export type Queue = NonNullable<OrdersQuery['queue']>;
export const QUEUES: { value: Queue | undefined; label: string }[] = [
  { value: undefined, label: 'Latest' },
  { value: 'open', label: 'Open' },
  { value: 'late', label: 'Late' },
  { value: 'unpaid', label: 'Unpaid' },
];

const MAX_DAYS = 366;
const DEFAULT_DAYS = 30;

export interface Filters {
  store: Store;
  from: string;
  to: string;
  queue: Queue | undefined;
}

/** Reads the address bar. Anything missing or invalid falls back to a safe default. */
export function readFilters(
  params: URLSearchParams,
  stores: Store[],
  defaultDays = DEFAULT_DAYS,
): Filters | null {
  const store = stores.find((item) => item.slug === params.get('store')) ?? stores[0];
  if (!store) return null;
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const days = isDayKey(from) && isDayKey(to) ? countDays(from, to) : 0;
  const valid = days >= 1 && days <= MAX_DAYS;
  return {
    store,
    from: valid ? from : addDays(store.today, 1 - defaultDays),
    to: valid ? to : store.today,
    queue: QUEUES.find((item) => item.value && item.value === params.get('queue'))?.value,
  };
}

export function useFilters(workspace: Workspace) {
  const [params, setParams] = useSearchParams();
  const update = (changes: Record<string, string | undefined>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { preventScrollReset: true },
    );
  return { filters: readFilters(params, workspace.stores), update };
}
