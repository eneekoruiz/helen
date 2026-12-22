'use client';

import { useEffect } from 'react';

import { toast } from 'sonner';

import { useData } from './HelenProvider';

function ring() {
  const context = new AudioContext();
  for (let beep = 0; beep < 3; beep += 1) {
    const tone = context.createOscillator();
    const volume = context.createGain();
    const at = context.currentTime + beep * 0.5;
    tone.frequency.value = 880;
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.exponentialRampToValueAtTime(0.3, at + 0.03);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.38);
    tone.connect(volume).connect(context.destination);
    tone.start(at);
    tone.stop(at + 0.4);
  }
  setTimeout(() => void context.close(), 2000);
}

/** The timers also ring here while the page is open. */
export default function Bell() {
  const { state, act } = useData();
  const timers = state?.timers;
  useEffect(() => {
    const waits = (timers ?? []).map((timer) => {
      const left = Date.parse(timer.endsAt) - Date.now();
      return setTimeout(
        () => {
          ring();
          toast(`Se acabó el tiempo: ${timer.label}`, { duration: 20_000 });
          void act({ action: 'stopTimer', id: timer.id });
        },
        Math.max(0, left),
      );
    });
    return () => waits.forEach(clearTimeout);
  }, [timers, act]);
  return null;
}
