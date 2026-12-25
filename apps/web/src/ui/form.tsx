import { useMutation } from '@tanstack/react-query';
import { useId, useRef, type ComponentProps, type FormEvent, type ReactNode } from 'react';
import { ApiError, command, queryClient, SESSION_KEY } from '../api';

interface Command<T> {
  method?: 'POST' | 'PATCH';
  path: string;
  onSuccess: (result: T) => void;
  /** Sent along, but not part of what makes two requests the same. */
  extra?: () => object;
}

/**
 * Sends a change. A retry of the same change keeps its key, so it can never be
 * applied twice, even when the first answer was lost on the way.
 */
export function useCommand<T = unknown>({ method = 'POST', path, onSuccess, extra }: Command<T>) {
  const attempt = useRef({ content: '', key: '' });
  return useMutation<T, Error, object>({
    mutationFn: (body) => {
      const content = JSON.stringify([path, body]);
      if (attempt.current.content !== content) {
        attempt.current = { content, key: crypto.randomUUID() };
      }
      return command<T>(method, path, { ...body, ...extra?.() }, attempt.current.key);
    },
    onSuccess: (result) => {
      attempt.current = { content: '', key: '' };
      refresh();
      onSuccess(result);
    },
    onError: (error) => {
      // The screen was out of date, so load what is true now.
      if (error instanceof ApiError && error.status === 409) refresh();
    },
  });
}
const refresh = () =>
  void queryClient.invalidateQueries({
    predicate: ({ queryKey }) => queryKey[0] !== SESSION_KEY[0] && queryKey[0] !== 'workspace',
  });

export function fieldError(error: Error | null, path: string): string | undefined {
  return error instanceof ApiError
    ? error.fieldErrors.find((item) => item.path === path)?.message
    : undefined;
}

/** What went wrong, unless a field already says it. */
export function FormError({ error, fields = [] }: { error: Error | null; fields?: string[] }) {
  if (!error) return null;
  const shown = error instanceof ApiError ? error.fieldErrors : [];
  if (shown.length && shown.every((item) => fields.includes(item.path))) return null;
  const extra = shown.filter((item) => !fields.includes(item.path) && item.message);
  const text =
    error instanceof ApiError && error.code === 'INVALID_REQUEST' && extra.length
      ? extra.map((item) => item.message).join(' ')
      : error.message;
  return (
    <p role="alert" className="rounded-control bg-negative-tint px-3.5 py-2.5 text-negative">
      {text}
    </p>
  );
}

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
  className?: string;
}
type Wiring = { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string };

function Labelled({
  label,
  hint,
  error,
  className = '',
  children,
}: FieldProps & { children: (wiring: Wiring) => ReactNode }) {
  const id = useId();
  const described = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ');
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block font-medium">
        {label}
      </label>
      {children({
        id,
        ...(error ? { 'aria-invalid': true } : {}),
        ...(described ? { 'aria-describedby': described } : {}),
      })}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-[13px] text-negative">
          {error}
        </p>
      )}
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-[13px] text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

export function TextField({
  label,
  hint,
  error,
  className = '',
  ...input
}: FieldProps & ComponentProps<'input'>) {
  return (
    <Labelled {...{ label, hint, error, className }}>
      {(wiring) => <input {...wiring} autoComplete="off" {...input} className="field" />}
    </Labelled>
  );
}
export function TextArea({
  label,
  hint,
  error,
  className = '',
  ...input
}: FieldProps & ComponentProps<'textarea'>) {
  return (
    <Labelled {...{ label, hint, error, className }}>
      {(wiring) => <textarea {...wiring} rows={3} {...input} className="field" />}
    </Labelled>
  );
}
export function SelectField({
  label,
  hint,
  error,
  className = '',
  ...input
}: FieldProps & ComponentProps<'select'>) {
  return (
    <Labelled {...{ label, hint, error, className }}>
      {(wiring) => <select {...wiring} {...input} className="field" />}
    </Labelled>
  );
}

export function Actions({
  submit,
  busy,
  danger = false,
  onCancel,
  back = 'Cancel',
}: {
  submit: string;
  busy: boolean;
  danger?: boolean;
  onCancel: () => void;
  back?: string;
}) {
  return (
    <div className="flex flex-wrap justify-end gap-2 pt-1">
      <button type="button" className="control max-sm:flex-1" onClick={onCancel}>
        {back}
      </button>
      <button
        type="submit"
        disabled={busy}
        className={`control max-sm:flex-1 ${danger ? 'control-danger' : 'control-primary'}`}
      >
        {busy ? 'Saving…' : submit}
      </button>
    </div>
  );
}

/** Reads a submitted form as plain text values. */
export function readForm(event: FormEvent<HTMLFormElement>): Record<string, string> {
  event.preventDefault();
  const values: Record<string, string> = {};
  new FormData(event.currentTarget).forEach((value, name) => {
    values[name] = String(value).trim();
  });
  return values;
}
