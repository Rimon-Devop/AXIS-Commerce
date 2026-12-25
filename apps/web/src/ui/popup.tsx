import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

interface PopupProps {
  /** Names the panel. */
  label: string;
  /** Names the button when its own text is not enough. */
  triggerLabel?: string;
  trigger: ReactNode;
  triggerClass: string;
  panelClass?: string;
  children: (close: () => void) => ReactNode;
}

/** A button that opens a small panel. Escape and outside clicks close it. */
export function Popup({
  label,
  triggerLabel,
  trigger,
  triggerClass,
  panelClass = '',
  children,
}: PopupProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const trigger = button.current;
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
      // Focus falls back to the page when the panel that held it closes.
      if (document.activeElement === document.body) trigger?.focus();
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-label={triggerLabel}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className={triggerClass}
        onClick={() => setOpen(!open)}
      >
        {trigger}
      </button>
      {open && (
        <div
          id={id}
          role="group"
          aria-label={label}
          className={`absolute top-full z-30 mt-1.5 rounded-control border border-rule bg-panel text-ink shadow-[0_8px_24px_rgb(22_27_34/0.14)] ${panelClass}`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
