/**
 * Tiny SVG note-value glyphs for the toolbar palette (whole, half, quarter,
 * eighth, sixteenth, plus rest and dot). Drawn by hand so they look crisp at
 * toolbar size without depending on a music font.
 */

interface NoteIconProps {
  /** Base duration in beats: 4 | 2 | 1 | 0.5 | 0.25 */
  beats: number;
  size?: number;
}

export default function NoteIcon({ beats, size = 24 }: NoteIconProps) {
  const filled = beats <= 1;
  const hasStem = beats < 4;
  const flags = beats === 0.5 ? 1 : beats === 0.25 ? 2 : 0;

  // Head centered near the bottom; stem rises on the right.
  const headCx = 9;
  const headCy = 21;
  const stemX = 13.4;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 28"
      fill="none"
      aria-hidden="true"
    >
      <ellipse
        cx={headCx}
        cy={headCy}
        rx="5"
        ry="3.6"
        transform={`rotate(-20 ${headCx} ${headCy})`}
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.6"
      />
      {hasStem && (
        <line
          x1={stemX}
          y1={headCy - 1.4}
          x2={stemX}
          y2="3"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      )}
      {flags >= 1 && (
        <path
          d={`M ${stemX} 3 C ${stemX + 5} 6, ${stemX + 5.5} 10, ${stemX + 2} 14`}
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          fill="none"
        />
      )}
      {flags >= 2 && (
        <path
          d={`M ${stemX} 8 C ${stemX + 5} 11, ${stemX + 5.5} 14, ${stemX + 2} 18`}
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          fill="none"
        />
      )}
    </svg>
  );
}

export function RestIcon({ size = 24 }: { size?: number }) {
  // Stylized quarter rest.
  return (
    <svg width={size} height={size} viewBox="0 0 20 28" fill="none" aria-hidden="true">
      <path
        d="M 8 3 L 13 9.5 C 10.5 12, 10.5 13.5, 13 16.5 L 9.5 16.5 C 7.5 18.5, 8 21, 10.5 23 C 6.5 22.5, 5.5 19, 8.5 16.5 L 12 16.5 C 9 13.5, 9 11.5, 11.5 9.5 Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function DotIcon({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 28" fill="none" aria-hidden="true">
      <ellipse
        cx="7"
        cy="16"
        rx="4.4"
        ry="3.2"
        transform="rotate(-20 7 16)"
        fill="currentColor"
      />
      <circle cx="16" cy="15" r="2" fill="currentColor" />
    </svg>
  );
}
