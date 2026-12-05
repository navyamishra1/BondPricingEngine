export function BrandMark({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <svg
        width="34"
        height="34"
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="bondiqCurveGrad" x1="4" y1="28" x2="32" y2="8" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#42D9FF" />
            <stop offset="100%" stopColor="#777BFA" />
          </linearGradient>
        </defs>
        <rect
          x="1.5"
          y="1.5"
          width="33"
          height="33"
          rx="10"
          fill="rgba(66,217,255,0.08)"
          stroke="rgba(66,217,255,0.35)"
        />
        <path
          d="M8 25 C 14 25, 16 18, 21 15 C 24 13, 27 11, 29 10"
          stroke="url(#bondiqCurveGrad)"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <circle cx="29" cy="10" r="2.2" fill="#42D9FF" />
      </svg>
      {!collapsed && (
        <div className="min-w-0">
          <div className="text-[15px] font-semibold tracking-[0.18em] text-ink-primary">BOND IQ</div>
          <div className="truncate text-[11px] text-ink-muted">Precision in every price</div>
        </div>
      )}
    </div>
  );
}
