/** The show's mark — a clue tile with a gold question mark (same art as the favicon). */
export function LogoMark({ size = 56, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="wtq-logo-tile" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a52c9" />
          <stop offset="1" stopColor="#16296b" />
        </linearGradient>
        <linearGradient id="wtq-logo-gold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd966" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="58" height="58" rx="13" fill="url(#wtq-logo-tile)" stroke="url(#wtq-logo-gold)" strokeWidth="3" />
      <path d="M10 16c0-3.9 3.1-7 7-7h30c3.9 0 7 3.1 7 7v4H10z" fill="#ffffff" opacity=".07" />
      <text
        x="32"
        y="48"
        textAnchor="middle"
        fontFamily="Georgia, 'Times New Roman', serif"
        fontWeight="700"
        fontSize="46"
        fill="url(#wtq-logo-gold)"
      >
        ?
      </text>
    </svg>
  );
}
