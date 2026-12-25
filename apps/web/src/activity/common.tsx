import { Ban, Check, Clock, LoaderCircle, OctagonAlert, RotateCw, X } from 'lucide-react';
import type { ErrorCategory, JobState, JobType } from '@axis/commerce-domain';
import { Tag } from '../ui/status';

export const JOB_NAMES: Record<JobType, string> = {
  webhook: 'Webhook',
  sync: 'Sync',
  import: 'File import',
  lowStock: 'Low-stock alert',
  summary: 'Daily summary',
};

export const PROBLEM_NAMES: Record<ErrorCategory, string> = {
  timeout: 'No answer in time',
  unavailable: 'Shop unavailable',
  rateLimited: 'Too many requests',
  conflict: 'Changed at the same time',
  interrupted: 'Worker stopped',
  internal: 'Error inside AXIS',
  credentials: 'Access refused',
  invalid: 'Unreadable content',
  unsupported: 'Not supported',
};

const STATES: Record<JobState, Parameters<typeof Tag>[0]> = {
  queued: { tone: 'neutral', icon: Clock, children: 'Queued' },
  running: { tone: 'info', icon: LoaderCircle, children: 'Running' },
  retrying: { tone: 'caution', icon: RotateCw, children: 'Will try again' },
  succeeded: { tone: 'positive', icon: Check, children: 'Done' },
  failed: { tone: 'negative', icon: X, children: 'Failed' },
  dead: { tone: 'negative', icon: OctagonAlert, children: 'Gave up' },
  cancelled: { tone: 'neutral', icon: Ban, children: 'Closed' },
};
export const JobTag = ({ state }: { state: JobState }) => <Tag {...STATES[state]} />;

/** How often a screen asks again: quickly while something is on its way. */
export const pace = (busy: boolean) => (busy ? 2000 : 15_000);

export function span(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${Math.round(ms / 100) / 10} s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)} min`;
  return `${Math.round(ms / 3_600_000)} h`;
}
