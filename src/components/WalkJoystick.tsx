import { useRef } from 'react';

interface WalkJoystickProps {
  /** x: right is positive, y: forward is positive, both -1..1. */
  onStick: (x: number, y: number) => void;
}

const DEAD_ZONE = 0.12;

// On-screen stick for walking (touch or mouse). Sends a direction only; the look drag stays on the canvas.
export function WalkJoystick({ onStick }: WalkJoystickProps) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);
  const pointerRef = useRef<number | null>(null);

  const moveTo = (clientX: number, clientY: number) => {
    const base = baseRef.current;
    const knob = knobRef.current;
    if (!base || !knob) return;
    const rect = base.getBoundingClientRect();
    const max = rect.width * 0.32;
    let dx = clientX - (rect.left + rect.width / 2);
    let dy = clientY - (rect.top + rect.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > max) {
      dx = (dx / len) * max;
      dy = (dy / len) * max;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    let x = dx / max;
    let y = -dy / max;
    if (Math.hypot(x, y) < DEAD_ZONE) {
      x = 0;
      y = 0;
    }
    onStick(x, y);
  };

  const release = () => {
    pointerRef.current = null;
    if (knobRef.current) knobRef.current.style.transform = 'translate(0px, 0px)';
    onStick(0, 0);
  };

  return (
    <div className="toy-panel rounded-3xl p-2.5 sm:p-3.5 pointer-events-auto text-[#2B2118] flex flex-col items-center gap-1.5">
      <div className="font-display text-xs sm:text-sm font-bold">Walk</div>
      <div
        ref={baseRef}
        role="application"
        aria-label="Walk joystick"
        onPointerDown={(e) => {
          e.preventDefault();
          pointerRef.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          moveTo(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (pointerRef.current !== e.pointerId) return;
          moveTo(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (pointerRef.current !== e.pointerId) return;
          release();
        }}
        onPointerCancel={() => release()}
        style={{ touchAction: 'none' }}
        className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-[#FFF9E6] border-4 border-[#2B2118]/25 select-none"
      >
        <div
          ref={knobRef}
          className="absolute left-1/2 top-1/2 w-12 h-12 sm:w-14 sm:h-14 -ml-6 -mt-6 sm:-ml-7 sm:-mt-7 rounded-full bg-[#2B2118]/80 pointer-events-none"
        />
      </div>
    </div>
  );
}
