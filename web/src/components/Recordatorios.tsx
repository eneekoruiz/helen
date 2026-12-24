'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { X } from 'lucide-react';

import { api } from '@/lib/client/api';
import { RECORDATORIOS_APP, type AppAddress } from '@/lib/contract';

import { useData } from './HelenProvider';

const OpenContext = createContext<((place: string) => void) | null>(null);
/** Opens his app over Helen, at "hoy", "gimnasio", "lista:<id>"… Null in the demo, which has no app behind it. */
export const useRecordatorios = () => useContext(OpenContext);

/** It lives above the pages: whatever changes in them, his app does not close while he is using it. */
export default function Recordatorios({ children }: { children: ReactNode }) {
  const { session, refresh } = useData();
  const [place, setPlace] = useState<string | null>(null);
  const close = useCallback(() => {
    setPlace(null);
    // What he has done in there has to show out here.
    void refresh();
  }, [refresh]);
  return (
    <OpenContext.Provider value={session?.signedIn ? setPlace : null}>
      {children}
      {place !== null && !session?.locked && <Inside place={place} onClose={close} />}
    </OpenContext.Provider>
  );
}

function Inside({ place, onClose }: { place: string; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const out = useRef<HTMLButtonElement>(null);
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('Abriendo Recordatorios');

  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
    out.current?.focus();
    let gone = false;
    void (async () => {
      try {
        const there = await api<AppAddress>('/api/recordatorios', { ir: place });
        if (gone) return;
        if (there.inside) return setUrl(there.url);
        const tab = window.open(there.url, '_blank');
        if (!tab) return setNote('Todavía no se puede abrir aquí dentro. Dale a «Abrir fuera».');
        tab.opener = null;
        onClose();
      } catch (error) {
        if (!gone) setNote(error instanceof Error ? error.message : 'No se ha podido abrir.');
      }
    })();
    return () => {
      gone = true;
    };
  }, [place, onClose]);

  return (
    <dialog ref={ref} className="over over--app" aria-label="Recordatorios" onClose={onClose}>
      <div className="over__head">
        <h2>Recordatorios</h2>
        <a href={RECORDATORIOS_APP} target="_blank" rel="noreferrer">
          Abrir fuera
        </a>
        <button ref={out} type="button" className="icon" aria-label="Cerrar" onClick={() => ref.current?.close()}>
          <X aria-hidden="true" />
        </button>
      </div>
      <div className="over__app">
        <p role="status">{note}</p>
        {url && (
          <iframe
            title="Recordatorios"
            src={url}
            sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads"
            allow="clipboard-write; web-share"
            onLoad={() => setNote('')}
          />
        )}
      </div>
    </dialog>
  );
}
