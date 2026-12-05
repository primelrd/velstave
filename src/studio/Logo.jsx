// Velstave mark B, the Geometric Signal Mark (approved by the owner on 2026-11-30;
// source: docs/branding/b-geometric-signal-mark.svg): five level bars whose tops
// trace a signal. Colours may be CSS values, including theme variables, so the
// studio can repaint it.
export default function Logo({ size = 28, tile = '#111214', stroke = '#f2f2f2' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 128 128" aria-hidden="true" data-logo="geometric-signal">
      <rect width="128" height="128" rx="28" style={{ fill: tile }} />
      <g style={{ fill: stroke }}>
        <rect x="22" y="58" width="12" height="40" rx="6" />
        <rect x="40" y="34" width="12" height="64" rx="6" />
        <rect x="58" y="46" width="12" height="36" rx="6" />
        <rect x="76" y="30" width="12" height="52" rx="6" />
        <rect x="94" y="22" width="12" height="40" rx="6" />
      </g>
    </svg>
  );
}
