import type { ErrorCategory } from '@axis/commerce-domain';

/**
 * A failure that is safe to show. The message never holds an address, a
 * header, a credential or text that another server sent.
 */
export class JobError extends Error {
  constructor(
    readonly category: ErrorCategory,
    message: string,
    /** How long the other side asked us to wait, in milliseconds. */
    readonly wait = 0,
  ) {
    super(message);
  }
}
export const invalid = (message: string) => new JobError('invalid', message);
