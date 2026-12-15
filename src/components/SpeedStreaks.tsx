interface SpeedStreaksProps {
  intensity: number; // 0..1
  reducedMotion: boolean;
}

const STREAK_ANGLES = [
  12, 26, 42, 138, 154, 168, 192, 206, 222, 318, 334, 348,
];

export function SpeedStreaks({ intensity, reducedMotion }: SpeedStreaksProps) {
  if (reducedMotion || intensity <= 0.03) return null;

  return (
    <div
      className="fixed inset-0 pointer-events-none z-10 overflow-hidden"
      style={{ opacity: Math.min(0.85, intensity * 0.9) }}
      aria-hidden="true"
    >
      {STREAK_ANGLES.map((deg, idx) => (
        <div
          key={deg}
          className="absolute left-1/2 top-1/2 origin-left"
          style={{
            width: '55vmax',
            height: idx % 2 === 0 ? '3px' : '2px',
            transform: `rotate(${deg}deg) translateX(34vmin)`,
            background:
              'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.72) 55%, rgba(255,255,255,0) 100%)',
            borderRadius: '9999px',
          }}
        />
      ))}
    </div>
  );
}
