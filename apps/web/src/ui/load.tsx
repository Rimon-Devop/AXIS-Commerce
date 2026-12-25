import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Failed } from './states';

/** Loading, failed, refreshing and ready states for one part of the page. */
export function Load<T>(props: {
  query: Pick<UseQueryResult<T>, 'data' | 'error' | 'isPending' | 'isPlaceholderData' | 'refetch'>;
  what: string;
  skeleton: ReactNode;
  children: (data: T) => ReactNode;
}) {
  const { query, what, skeleton, children } = props;
  if (query.isPending) return skeleton;
  if (query.data === undefined) {
    return (
      <Failed
        error={query.error ?? new Error('Try again.')}
        retry={() => void query.refetch()}
        what={what}
      />
    );
  }
  return (
    <div
      className={`eases flex flex-1 flex-col ${query.isPlaceholderData ? 'opacity-50' : ''}`}
      aria-busy={query.isPlaceholderData}
    >
      {children(query.data)}
    </div>
  );
}
