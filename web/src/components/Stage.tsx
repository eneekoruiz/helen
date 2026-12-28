'use client';

import { useEffect, useState } from 'react';

import dynamic from 'next/dynamic';

import { useNow } from '@/hooks/useNow';
import { faceFor, feel, LOOK, moodOf, placeOfHim, type Feeling } from '@/lib/cara';

import Animal from './Animal';
import { useData, useTalk } from './HelenProvider';

const Helen3D = dynamic(() => import('./helen/Helen3D'), { ssr: false });

const MINUTE = 60_000;
function light(hour: number): 'manana' | 'dia' | 'tarde' | 'noche' {
  if (hour >= 7 && hour < 11) return 'manana';
  if (hour >= 11 && hour < 18) return 'dia';
  if (hour >= 18 && hour < 21) return 'tarde';
  return 'noche';
}

/** How she takes the last thing he has said, for a moment. */
function useFeeling(said: string | undefined): Feeling | null {
  const [feeling, setFeeling] = useState<Feeling | null>(null);
  useEffect(() => {
    const now = said ? feel(said) : null;
    setFeeling(now);
    if (!now) return;
    const timer = setTimeout(() => setFeeling(null), 15_000);
    return () => clearTimeout(timer);
  }, [said]);
  return feeling;
}

/** Her in her studio: the face of the moment, or always the one he has chosen. The backdrop follows the hour of the day. */
export default function Stage() {
  const { session, state } = useData();
  const { live, phase, pleased, problem, level, viseme } = useTalk();
  const now = useNow();
  const look = state?.look ?? LOOK;
  const hour = now.getHours();
  const { him, woke, laundry, still } = state?.reglas ?? {};
  const last = state?.turns.at(-1);
  const before = state?.turns.at(-2);
  const feeling = useFeeling(live ? live.said : before?.role === 'user' && now.getTime() - Date.parse(before.at) < MINUTE ? before.text : undefined);
  const speaker = live ? live.who : last && now.getTime() - Date.parse(last.at) < 3 * MINUTE ? last.who : undefined;
  const { who } = faceFor(look, { hour, at: him && placeOfHim(him), ...(woke ? { awake: (now.getTime() - Date.parse(woke)) / MINUTE } : {}), speaker });
  const mood = moodOf(look, hour, {
    phase,
    shut: Boolean(session && (session.locked || (!session.signedIn && !session.demo))),
    wrong: Boolean(problem) || (state?.emergency?.stage === 3 && !state.emergency.active),
    pleased,
    feeling,
    still,
  });

  return (
    <div className="stage__set" data-light={light(hour)}>
      {who === 'helen' ? (
        <Helen3D className="stage__helen" mood={mood === 'surprised' ? 'listening' : mood === 'tired' ? 'idle' : mood} level={level} viseme={viseme} hour={hour + now.getMinutes() / 60} label="Helen" />
      ) : (
        <Animal key={who} className="stage__animal" who={who} mood={mood} washing={laundry?.state === 'por_tender' && him?.where !== 'fuera'} label="Helen" />
      )}
    </div>
  );
}
