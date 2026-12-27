'use client';

import { useState } from 'react';

import { ListChecks, Volume2, VolumeX } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import { lineOf } from '@/lib/ahora';

import Behind from './Behind';
import Over from './finanzas/Over';
import { useData, useTalk } from './HelenProvider';
import Level from './Level';
import Stage from './Stage';
import { DayList } from './Today';

/** Helen at the top of the conversation: her face, and in one line what she is doing or what waits for him. Behind it, everything. */
export default function Face() {
  const { state } = useData();
  const { live, phase, open, voice, setVoice } = useTalk();
  const now = useNow();
  const [shown, setShown] = useState<'behind' | 'day' | null>(null);
  const listening = phase === 'listening';
  const { text, tone } = lineOf(state, now, { live, listening, open });
  const left = state ? state.overdue.length + state.today.length : 0;

  return (
    <header className="face" data-call={open || listening || undefined}>
      <button type="button" className="round" aria-label={left ? `Tu día: ${left} por hacer` : 'Tu día'} onClick={() => setShown('day')}>
        <ListChecks aria-hidden="true" />
        {left > 0 && <span className="round__n">{left}</span>}
      </button>
      <button type="button" className="face__who" aria-label={`Helen. ${text}. Ver qué hace`} onClick={() => setShown('behind')}>
        <span className="face__photo" data-tone={tone}>
          {(open || listening) && <Level className="face__level" />}
          <Stage />
        </span>
        <span className="face__line" data-tone={tone} role="status">
          {text}
        </span>
      </button>
      <button type="button" className="round" aria-pressed={voice.on} aria-label="Que hable en voz alta" onClick={() => setVoice({ on: !voice.on })}>
        {voice.on ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
      </button>
      {shown === 'behind' && state && <Behind state={state} onClose={() => setShown(null)} />}
      {shown === 'day' && state && (
        <Over title="Tu día" onClose={() => setShown(null)}>
          <div className="over__body">
            <DayList state={state} />
          </div>
        </Over>
      )}
    </header>
  );
}
