import { useId, type ReactNode, type Ref } from 'react';

interface PanelProps {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Lets other parts of the page move focus here. */
  panelRef?: Ref<HTMLElement>;
}

export function Panel({ title, aside, children, className = '', panelRef }: PanelProps) {
  const id = useId();
  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      aria-labelledby={id}
      className={`flex min-w-0 scroll-mt-20 flex-col rounded-panel border border-line bg-panel ${className}`}
    >
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-3.5 pb-2.5 sm:px-5">
        <h2 id={id} className="mr-auto text-base">
          {title}
        </h2>
        {aside}
      </header>
      {children}
    </section>
  );
}
