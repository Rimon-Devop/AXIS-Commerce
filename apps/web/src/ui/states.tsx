import { CloudOff, Lock, RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { ApiError } from '../api';

export function Skeleton({ className }: { className: string }) {
  return <div className={`skeleton ${className}`} aria-hidden />;
}

export function Loading({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export function SkeletonRows({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <Loading label={label}>
      <div className="space-y-5 px-5 pt-3 pb-6">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex justify-between gap-6">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-4 w-1/5" />
          </div>
        ))}
      </div>
    </Loading>
  );
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-start justify-center px-5 py-8">
      <p className="font-semibold">{title}</p>
      <div className="mt-1 max-w-prose text-muted">{children}</div>
    </div>
  );
}

export function Failed({ error, retry, what }: { error: Error; retry: () => void; what: string }) {
  const denied = error instanceof ApiError && error.status === 403;
  const Icon = denied ? Lock : CloudOff;
  return (
    <div role="alert" className="flex flex-1 flex-col items-start justify-center px-5 py-7">
      <Icon size={20} className="text-muted" aria-hidden />
      <p className="mt-2 font-semibold">
        {denied ? `Your role does not include ${what}.` : `Could not load ${what}.`}
      </p>
      <p className="mt-1 text-muted">
        {denied ? 'Ask the workspace owner if you need it.' : error.message}
      </p>
      {!denied && (
        <button type="button" className="control control-small mt-3" onClick={retry}>
          <RotateCw size={15} aria-hidden /> Try again
        </button>
      )}
    </div>
  );
}
