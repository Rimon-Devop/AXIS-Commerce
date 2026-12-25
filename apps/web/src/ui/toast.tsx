import { useSyncExternalStore } from 'react';

let message = '';
let timer = 0;
const listeners = new Set<() => void>();
const set = (text: string) => {
  message = text;
  listeners.forEach((notify) => notify());
};

/** Confirms a finished action in the same words as the button that did it. */
export function announce(text: string): void {
  window.clearTimeout(timer);
  set(text);
  timer = window.setTimeout(() => set(''), 6000);
}

export function Toast() {
  const text = useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => message,
  );
  return (
    <div role="status" className="pointer-events-none fixed inset-x-4 bottom-5 z-40 text-center">
      {text && (
        <p className="inline-block rounded-control bg-ink px-4 py-2.5 font-medium text-white shadow-[0_8px_24px_rgb(22_27_34/0.25)]">
          {text}
        </p>
      )}
    </div>
  );
}
