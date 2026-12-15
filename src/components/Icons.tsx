export function CoasterIcon({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <path
        d="M3 20C7 20 8 9 14 9C20 9 20 18 25 18"
        stroke="#E63946"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M3 22.5C7 22.5 8 11.5 14 11.5C20 11.5 20 20.5 25 20.5"
        stroke="#F59E0B"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <rect x="10.5" y="4.5" width="7" height="4.5" rx="1.6" fill="#E63946" stroke="#2B2118" strokeWidth="1.6" />
      <circle cx="12" cy="9.2" r="1.3" fill="#2B2118" />
      <circle cx="16" cy="9.2" r="1.3" fill="#2B2118" />
    </svg>
  );
}

export function FlagIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M5 21V4" stroke="#2B2118" strokeWidth="2.6" strokeLinecap="round" />
      <path
        d="M6 4.5H18.5L15.5 8.5L18.5 12.5H6V4.5Z"
        fill="#E63946"
        stroke="#2B2118"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ArrowGlyph({
  direction,
  className = 'w-6 h-6',
}: {
  direction: 'up' | 'down' | 'left' | 'right';
  className?: string;
}) {
  const rotation =
    direction === 'up'
      ? 'rotate(0 12 12)'
      : direction === 'right'
        ? 'rotate(90 12 12)'
        : direction === 'down'
          ? 'rotate(180 12 12)'
          : 'rotate(270 12 12)';

  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <g transform={rotation}>
        <path
          d="M12 4L20 12.5H15V20H9V12.5H4L12 4Z"
          fill="#FFFDF7"
          stroke="#2B2118"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}

export function CameraIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect
        x="3"
        y="6.5"
        width="13"
        height="11"
        rx="2.5"
        fill="#FFD166"
        stroke="#2B2118"
        strokeWidth="2"
      />
      <path
        d="M16 10L21 7.5V16.5L16 14V10Z"
        fill="#EF476F"
        stroke="#2B2118"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function GearIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" fill="#FFD166" stroke="#2B2118" strokeWidth="2" />
      <path
        d="M12 2.8V5.2M12 18.8V21.2M4.8 6.5L6.8 7.7M17.2 16.3L19.2 17.5M2.8 12H5.2M18.8 12H21.2M4.8 17.5L6.8 16.3M17.2 7.7L19.2 6.5"
        stroke="#2B2118"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
