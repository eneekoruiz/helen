import { clock, dayKey } from '@/lib/dates';
import type { Clock } from '@/lib/logs';

/** The clock of this device, for the sums of a notebook. */
export const here = (now: Date): Clock => ({ today: dayKey(now), day: dayKey, time: clock });
