'use client';

import { usePathname, useRouter } from 'next/navigation';

import { ArrowUp, Mic, Square, X } from 'lucide-react';

import { useTalk } from './HelenProvider';
import Level from './Level';

/** The one big button: talk, send what was said, or make her stop. It works from any page. */
export default function MicButton({ className = '' }: { className?: string }) {
  const { phase, open, listen, listenDone, stop } = useTalk();
  const router = useRouter();
  const path = usePathname();

  const press = () => {
    if (open) return stop();
    if (phase === 'listening') return listenDone();
    if (phase === 'speaking' || phase === 'thinking') return stop();
    listen();
    if (path !== '/') router.push('/');
  };
  const label = open ? 'Terminar la conversación' : phase === 'listening' ? 'Enviar lo que he dicho' : phase === 'idle' ? 'Hablar con Helen' : 'Parar a Helen';

  return (
    <button type="button" className={`mic ${className}`} data-phase={open ? 'listening' : phase} onClick={press} aria-label={label}>
      {(open || phase === 'listening') && <Level className="mic__level" />}
      {open ? <X aria-hidden="true" /> : phase === 'listening' ? <ArrowUp aria-hidden="true" /> : phase === 'idle' ? <Mic aria-hidden="true" /> : <Square aria-hidden="true" />}
    </button>
  );
}
