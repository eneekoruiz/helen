'use client';

import { useEffect, useRef } from 'react';

import { useTalk } from './HelenProvider';

/** Grows with his voice. It writes to the element directly: sixty renders a second would be a waste. */
export default function Level({ className }: { className: string }) {
  const { level } = useTalk();
  const ring = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = requestAnimationFrame(function paint() {
      ring.current?.style.setProperty('--level', level.current.toFixed(3));
      frame = requestAnimationFrame(paint);
    });
    return () => cancelAnimationFrame(frame);
  }, [level]);
  return <span ref={ring} className={className} aria-hidden="true" />;
}
