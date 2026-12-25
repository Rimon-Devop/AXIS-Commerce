import { useSyncExternalStore } from 'react';

const EVENT = 'shop-storage';

/**
 * Small values kept on this device. Works for the visit when the browser
 * blocks storage.
 */
const memory = new Map<string, string>();
function read(key: string): string | null {
  try {
    return localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}
export function write(key: string, value: unknown): void {
  const text = JSON.stringify(value);
  memory.set(key, text);
  try {
    localStorage.setItem(key, text);
  } catch {
    // The copy in memory still serves this visit.
  }
  window.dispatchEvent(new Event(EVENT));
}
export function parse(text: string | null): unknown {
  try {
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}
export const load = (key: string) => parse(read(key));

/** Follows changes from this tab and from others. */
export const useStored = (key: string): string | null =>
  useSyncExternalStore(
    (notify) => {
      window.addEventListener(EVENT, notify);
      window.addEventListener('storage', notify);
      return () => {
        window.removeEventListener(EVENT, notify);
        window.removeEventListener('storage', notify);
      };
    },
    () => read(key),
  );
