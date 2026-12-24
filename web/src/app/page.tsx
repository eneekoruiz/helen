'use client';

import { useEffect, useState } from 'react';

import Link from 'next/link';

import { Settings, Volume2, VolumeX } from 'lucide-react';

import Composer from '@/components/Composer';
import Conversation from '@/components/Conversation';
import Signups from '@/components/control/Signups';
import { useData, useTalk } from '@/components/HelenProvider';
import Stage from '@/components/Stage';
import Today from '@/components/Today';

export default function HelenPage() {
  const { session } = useData();
  const { voice, setVoice, listen, send } = useTalk();
  const [away, setAway] = useState(false);
  /** He has something in his hands to send: Helen steps back to leave it room. */
  const [busy, setBusy] = useState(false);

  // "Oye Helen" on the PC and the shortcuts of the phone open the page ready to listen, or with the text written.
  const ready = Boolean(session?.signedIn || session?.demo);
  useEffect(() => {
    if (!ready) return;
    const query = new URLSearchParams(window.location.search);
    const text = query.get('texto');
    if (query.get('escucha') === '1') return listen(); // it stays in the address: "Oye Helen" reloads her window to call her again
    if (!text) return;
    window.history.replaceState(null, '', '/');
    void send({ text });
  }, [ready, listen, send]);

  return (
    <div className="home" data-away={away || busy || undefined}>
      <div className="stage">
        <Stage />
        <div className="stage__tools">
          <button type="button" className="round" aria-pressed={voice.on} aria-label="Que hable en voz alta" onClick={() => setVoice({ on: !voice.on })}>
            {voice.on ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
          </button>
          <Link href="/settings" className="round round--phone" aria-label="Ajustes">
            <Settings aria-hidden="true" />
          </Link>
        </div>
      </div>
      <div className="paper">
        <Signups home />
        <Conversation onAway={setAway} />
        <Composer onBusy={setBusy} />
      </div>
      <Today />
    </div>
  );
}
