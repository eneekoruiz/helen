'use client';

import { useEffect, useRef } from 'react';

import { outdated, update } from '@/lib/client/version';

/** He has just opened it, or come back: a second more goes unnoticed. */
const JUST = 6000;
/** He is not touching it. */
const STILL = 45_000;

/** A form half filled in, the cursor in a field or a sheet open: nothing of that may be lost. */
const writing = (): boolean =>
  Boolean(document.querySelector('dialog[open], input:focus, textarea:focus, select:focus')) ||
  [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input:not([type="checkbox"], [type="radio"], [type="hidden"])')].some((field) => (field.closest('.composer, .quick') ? field.value.trim() !== '' : field.value !== field.defaultValue));

/** Changes to the new version by itself, when it does not get in his way: on opening it, while it is out of sight or when he has left it alone. */
export function useFreshPage(busy: () => boolean): void {
  const ask = useRef(busy);
  useEffect(() => {
    ask.current = busy;
  });
  useEffect(() => {
    let seen = Date.now();
    let touched = 0;
    const look = () => {
      if (!outdated() || !navigator.onLine || ask.current() || writing()) return;
      const now = Date.now();
      if (document.hidden || (now - seen < JUST && touched < seen) || now - Math.max(touched, seen) > STILL) update();
    };
    const turn = () => {
      if (!document.hidden) seen = Date.now();
      look();
    };
    const touch = () => {
      touched = Date.now();
    };
    const often = setInterval(look, 5000);
    window.addEventListener('helen:version', look);
    document.addEventListener('visibilitychange', turn);
    for (const event of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(event, touch, { passive: true, capture: true });
    return () => {
      clearInterval(often);
      window.removeEventListener('helen:version', look);
      document.removeEventListener('visibilitychange', turn);
      for (const event of ['pointerdown', 'keydown', 'wheel']) window.removeEventListener(event, touch, { capture: true });
    };
  }, []);
}
