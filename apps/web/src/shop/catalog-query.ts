import { useQuery } from '@tanstack/react-query';
import type { Catalog } from '@axis/contracts';
import { get } from '../api';

export const useCatalog = (store: string) =>
  useQuery({
    queryKey: ['shop', store, 'catalog'],
    queryFn: () => get<Catalog>(`/public/stores/${encodeURIComponent(store)}/catalog`),
  });
