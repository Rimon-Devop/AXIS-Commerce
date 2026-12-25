import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

/** The width of an element, for charts that draw to fit. */
export function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

const desktop = window.matchMedia('(min-width: 1180px)');
/** True when there is room for a column beside the main one. */
export const useDesktop = () =>
  useSyncExternalStore(
    (notify) => {
      desktop.addEventListener('change', notify);
      return () => desktop.removeEventListener('change', notify);
    },
    () => desktop.matches,
  );
