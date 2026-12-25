import { ApiError } from '../api';

export const isMissing = (error: Error | null) => error instanceof ApiError && error.status === 404;
