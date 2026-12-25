import { MAX_ATTEMPTS, MAX_ATTEMPTS_TOTAL, retryDelay } from './tracking';

/** Work the background worker does. */
export const JOB_TYPES = ['webhook', 'sync', 'import', 'lowStock', 'summary'] as const;
export type JobType = (typeof JOB_TYPES)[number];

/**
 * `failed` cannot work however often it is tried. `dead` might, but used up its
 * tries. Both wait for a person.
 */
export const JOB_STATES = [
  'queued',
  'running',
  'retrying',
  'succeeded',
  'failed',
  'dead',
  'cancelled',
] as const;
export type JobState = (typeof JOB_STATES)[number];

export const ERROR_CATEGORIES = [
  'timeout',
  'unavailable',
  'rateLimited',
  'conflict',
  'interrupted',
  'internal',
  'credentials',
  'invalid',
  'unsupported',
] as const;
export type ErrorCategory = (typeof ERROR_CATEGORIES)[number];
const PERMANENT: readonly ErrorCategory[] = ['credentials', 'invalid', 'unsupported'];

/** Longest wait another service can ask for. */
const MAX_WAIT = 15 * 60_000;

export type NextStep = { state: 'retrying'; delay: number } | { state: 'failed' | 'dead' };

/** What happens after a failed try. `limit` is how many tries this job may use. */
export function afterFailure(
  tries: number,
  limit: number,
  category: ErrorCategory,
  spread: number,
  askedWait = 0,
): NextStep {
  if (PERMANENT.includes(category)) return { state: 'failed' };
  if (tries >= limit) return { state: 'dead' };
  // Tries added by hand must not wait for hours.
  const delay = retryDelay(Math.min(tries, MAX_ATTEMPTS - 1), spread);
  return { state: 'retrying', delay: Math.max(delay, Math.min(askedWait, MAX_WAIT)) };
}

/** A person can add one try at a time to a job that has stopped. */
export const canRetryJob = (state: JobState, tries: number): boolean =>
  (state === 'failed' || state === 'dead') && tries < MAX_ATTEMPTS_TOTAL;

/**
 * Whether what another shop sent should replace what is stored. Events can
 * arrive late and out of order, so an older state never wins.
 */
export function compareSource(
  stored: { modifiedAt: Date | null; hash: string | null },
  incoming: { modifiedAt: Date; hash: string },
): 'apply' | 'unchanged' | 'stale' {
  if (stored.modifiedAt && incoming.modifiedAt < stored.modifiedAt) return 'stale';
  return stored.hash === incoming.hash ? 'unchanged' : 'apply';
}
