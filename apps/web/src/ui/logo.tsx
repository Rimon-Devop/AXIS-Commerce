export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="square"
      aria-hidden
    >
      <path d="M4 21 12 3l8 18" stroke="currentColor" strokeWidth="2.4" />
      <path d="M1 15.5h22" stroke="var(--color-nav-tick)" strokeWidth="1.8" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-2.5 text-white">
      <Mark />
      <span className="font-display text-[19px] leading-none font-extrabold tracking-[0.09em]">
        AXIS
      </span>
    </span>
  );
}
