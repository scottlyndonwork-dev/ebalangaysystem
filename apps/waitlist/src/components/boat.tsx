'use client';

import { useRef } from 'react';
import { PLANK_COUNT, PLANKS } from '@/lib/boat';

/**
 * The sign-up progress indicator. Planks already in place when it first shows stay still; each
 * plank placed after that settles once (300 ms, none with reduced motion).
 */
export function Boat({
  placed,
  label,
  className = '',
}: {
  placed: number;
  /** e.g. "Your boat: 4 of 10 planks in place". Leave out where the boat is only decoration. */
  label?: string;
  className?: string;
}) {
  const firstPlaced = useRef(placed);
  const count = Math.max(0, Math.min(PLANK_COUNT, placed));
  return (
    <svg
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      viewBox="0 8 320 104"
      className={`h-auto w-full max-w-xs ${className}`}
    >
      {PLANKS.map((p, i) => {
        const done = i < count;
        return (
          <path
            key={p.id}
            d={p.d}
            fill={done ? (i % 2 ? 'var(--color-sky)' : 'var(--color-sky-deep)') : 'none'}
            stroke="var(--color-ink)"
            strokeOpacity={done ? 0.9 : 0.18}
            strokeWidth={done ? 1.2 : 1}
            strokeDasharray={done ? undefined : '4 3'}
            strokeLinejoin="round"
            className={done && i >= firstPlaced.current ? 'plank-settle' : undefined}
          />
        );
      })}
    </svg>
  );
}
