'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { play, type Direction } from './loop';
import { FRAME, POSTER } from './stage';

export type HelenMood = 'idle' | 'listening' | 'thinking' | 'speaking' | 'happy' | 'concerned' | 'sleeping';
export type Viseme = 'sil' | 'a' | 'e' | 'i' | 'o' | 'u' | 'm';

export interface Helen3DProps {
  mood: HelenMood;
  /** Voice volume, 0..1. Read on every frame, so it never re-renders. */
  level?: RefObject<number>;
  /** Shape of the mouth while she talks. Read on every frame. */
  viseme?: RefObject<Viseme>;
  /** Hour of the day, 0-24: moves the light. The clock of the device when missing. */
  hour?: number;
  className?: string;
  /** Accessible name. */
  label?: string;
}

/** Same window as the canvas, so the picture and the live figure match to the pixel when one fades into the other. */
const scale = `min(100cqh / ${FRAME.height}, 100cqw / ${FRAME.width})`;

export default function Helen3D({ mood, level, viseme, hour, className, label = 'Helen' }: Helen3DProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const direction = useRef<Direction>({ mood });
  const [live, setLive] = useState(false);

  useEffect(() => {
    direction.current = { mood, hour, level, viseme };
  }, [mood, hour, level, viseme]);

  // Without WebGL2, or if the mesh does not arrive, the picture simply stays.
  useEffect(() => play(canvas.current!, () => direction.current, setLive), []);

  return (
    // Containment makes this the frame of its children without choosing a position: that belongs to className, like the size.
    <div role="img" aria-label={label} className={className} style={{ contain: 'layout paint', containerType: 'size' }}>
      <img
        src="/helen/poster.webp"
        alt=""
        draggable={false}
        style={{
          position: 'absolute',
          top: 0,
          left: '50%',
          width: `calc(${POSTER.width} * ${scale})`,
          height: `calc(${POSTER.height} * ${scale})`,
          maxWidth: 'none',
          transform: 'translateX(-50%)',
          opacity: live ? 0 : 1,
          transition: 'opacity 240ms linear 120ms',
        }}
      />
      <canvas
        ref={canvas}
        aria-hidden
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: live ? 1 : 0, transition: 'opacity 240ms linear' }}
      />
    </div>
  );
}
