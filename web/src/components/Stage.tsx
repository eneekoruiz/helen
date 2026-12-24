'use client';

import dynamic from 'next/dynamic';

import { useNow } from '@/hooks/useNow';

import { useData, useTalk } from './HelenProvider';
import type { HelenMood } from './helen/Helen3D';

const Helen3D = dynamic(() => import('./helen/Helen3D'), { ssr: false });

function light(hour: number): 'manana' | 'dia' | 'tarde' | 'noche' {
  if (hour >= 7 && hour < 11) return 'manana';
  if (hour >= 11 && hour < 18) return 'dia';
  if (hour >= 18 && hour < 21) return 'tarde';
  return 'noche';
}

/** Helen in her studio. The backdrop follows the hour of the day. */
export default function Stage() {
  const { session, state } = useData();
  const { phase, pleased, problem, level, viseme } = useTalk();
  const now = useNow();

  const mood: HelenMood =
    phase !== 'idle'
      ? phase
      : session && (session.locked || (!session.signedIn && !session.demo))
        ? 'sleeping'
        : problem
          ? 'concerned'
          : pleased
            ? 'happy'
            : state?.emergency?.stage === 3 && !state.emergency.active
              ? 'concerned'
              : 'idle';

  return (
    <div className="stage__set" data-light={light(now.getHours())}>
      <Helen3D className="stage__helen" mood={mood} level={level} viseme={viseme} hour={now.getHours() + now.getMinutes() / 60} label="Helen" />
    </div>
  );
}
