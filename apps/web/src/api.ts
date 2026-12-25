import { QueryClient } from '@tanstack/react-query';
import type { ApiErrorBody, Session } from '@axis/contracts';

export class ApiError extends Error {
  constructor(
    /** 0 when the server could not be reached. */
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId: string | null = null,
    readonly fieldErrors: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
}

export const SESSION_KEY = ['session'];

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failures, error) =>
        failures < 2 && error instanceof ApiError && (error.status === 0 || error.status >= 500),
    },
  },
});

type Method = 'GET' | 'POST' | 'PATCH';

async function call<T>(method: Method, path: string, body?: unknown, key?: string): Promise<T> {
  const session = queryClient.getQueryData<Session | null>(SESSION_KEY);
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      ...(method !== 'GET'
        ? {
            headers: {
              'Content-Type': body instanceof Blob ? 'text/csv' : 'application/json',
              ...(session ? { 'X-CSRF-Token': session.csrfToken } : {}),
              ...(key ? { 'Idempotency-Key': key } : {}),
            },
            body: body instanceof Blob ? body : JSON.stringify(body ?? {}),
          }
        : {}),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'The server could not be reached. Check your connection.');
  }
  if (response.status === 204) return undefined as T;
  if (response.ok && response.headers.get('Content-Type')?.startsWith('text/csv')) {
    const name = /filename="?([^";]+)/.exec(response.headers.get('Content-Disposition') ?? '')?.[1];
    return { name: name ?? 'report.csv', file: await response.blob() } as T;
  }
  const data: unknown = await response.json().catch(() => null);
  if (response.ok) return data as T;

  const error = (data as ApiErrorBody | null)?.error;
  // An expired session sends the person back to sign in from any screen.
  if (response.status === 401 && error?.code === 'UNAUTHENTICATED' && session) {
    queryClient.setQueryData(SESSION_KEY, null);
  }
  throw new ApiError(
    response.status,
    error?.code ?? 'UNKNOWN',
    error?.message ?? 'The server is not responding properly. Try again shortly.',
    error?.requestId,
    error?.fieldErrors,
  );
}

export const get = <T>(path: string, params: Record<string, string | undefined> = {}) => {
  const entries = Object.entries(params).filter((pair): pair is [string, string] => !!pair[1]);
  const query = new URLSearchParams(entries).toString();
  return call<T>('GET', query ? `${path}?${query}` : path);
};
export const post = <T>(path: string, body?: unknown) => call<T>('POST', path, body);
/** A write inside a workspace. The key makes a repeated request safe. */
export const command = <T>(
  method: 'POST' | 'PATCH',
  path: string,
  body: unknown,
  key: string,
): Promise<T> => call<T>(method, path, body, key);

export async function loadSession(): Promise<Session | null> {
  try {
    return await get<Session>('/auth/session');
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}
