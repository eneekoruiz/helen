import { useMemo, useSyncExternalStore } from 'react';

const subscribe = (tick: () => void) => {
  const timer = setInterval(tick, 15_000);
  return () => clearInterval(timer);
};
const minute = () => Math.floor(Date.now() / 60_000);

/** The current minute. While the page hydrates it is noon of an arbitrary day, the same on the server and in the browser. */
export function useNow(): Date {
  const now = useSyncExternalStore(subscribe, minute, () => 0);
  return useMemo(() => (now === 0 ? new Date(2026, 0, 1, 12) : new Date(now * 60_000)), [now]);
}
