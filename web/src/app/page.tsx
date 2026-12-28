'use client';

import { useEffect } from 'react';

import Composer from '@/components/Composer';
import Conversation from '@/components/Conversation';
import Face from '@/components/Face';
import { useData, useTalk } from '@/components/HelenProvider';
import Today from '@/components/Today';

export default function HelenPage() {
  const { session } = useData();
  const { listen, send } = useTalk();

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
    <div className="home">
      <div className="chat">
        <Face />
        <Conversation />
        <Composer />
      </div>
      <Today />
    </div>
  );
}
