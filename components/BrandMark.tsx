/**
 * Brand glyph — a compact frequency-bar cluster painted with the wavelength
 * spectrum. Echoes the spectrogram that runs through the whole app.
 */
export function BrandMark({ className }: { className?: string }) {
  const bars = [0.42, 0.72, 1, 0.58, 0.86, 0.34];
  return (
    <svg
      className={className}
      viewBox="0 0 36 36"
      fill="none"
      role="img"
      aria-label="why-stop-at-56k mark"
    >
      <defs>
        <linearGradient id="bm-spectrum" x1="0" y1="0" x2="36" y2="0">
          <stop offset="0" stopColor="#22d3ee" />
          <stop offset="0.4" stopColor="#6366f1" />
          <stop offset="0.7" stopColor="#a855f7" />
          <stop offset="1" stopColor="#ec4899" />
        </linearGradient>
      </defs>
      <rect width="36" height="36" rx="9" fill="rgba(255,255,255,0.04)" />
      {bars.map((h, i) => {
        const w = 3.4;
        const gap = 1.7;
        const x = 6 + i * (w + gap);
        const bh = 22 * h;
        return (
          <rect
            key={i}
            x={x}
            y={18 - bh / 2}
            width={w}
            height={bh}
            rx={1.7}
            fill="url(#bm-spectrum)"
          />
        );
      })}
    </svg>
  );
}
