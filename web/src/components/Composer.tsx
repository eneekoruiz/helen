'use client';

import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';

import { ArrowUp, Paperclip, X } from 'lucide-react';

import { attach } from '@/lib/client/files';
import { chipLabel, foodChips } from '@/lib/comidaChat';
import { empty, kept } from '@/lib/client/shelf';

import { useData, useTalk } from './HelenProvider';
import Level from './Level';
import MicButton from './MicButton';

/** What he may want with something that comes from another app. He can also write it, or say it. */
const WHAT_FOR = {
  link: ['Resúmemelo', 'Guárdamelo para luego', 'Avísame si cambia'],
  text: ['Apúntalo', 'Resúmemelo', 'Contéstale por mí'],
  file: ['Apunta lo que haga falta', 'Resúmemelo', 'Guárdalo en mi Drive'],
};

export default function Composer({ onBusy }: { onBusy(busy: boolean): void }) {
  const { wake, session } = useData();
  const { phase, open, files, setFiles, send, listenCancel } = useTalk();
  const [text, setText] = useState('');
  const [refused, setRefused] = useState<string | null>(null);
  const [shared, setShared] = useState<keyof typeof WHAT_FOR | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const ready = text.trim() !== '' || files.length > 0;
  useEffect(() => onBusy(shared !== null && ready), [onBusy, shared, ready]);

  // Shared from another app: it waits here until he says what it is for.
  const his = Boolean(session?.signedIn || session?.demo);
  useEffect(() => {
    if (!his) return;
    const take = async () => {
      const last = (await kept('shared').catch(() => [])).at(-1);
      if (window.location.search.includes('compartido')) {
        window.history.replaceState(null, '', '/');
        if (!last) setRefused('No me ha llegado lo que has compartido. Vuelve a mandármelo.');
      }
      if (!last) return;
      await empty('shared');
      const result = last.files.length ? await attach(last.files) : { attached: [], refused: null };
      setText(last.text);
      setFiles(result.attached);
      setRefused(result.refused);
      setShared(result.attached.length ? 'file' : /https?:\/\//.test(last.text) ? 'link' : 'text');
    };
    void take();
    const onReturn = () => document.visibilityState === 'visible' && void take();
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, [his, setFiles]);

  const add = async (picked: File[]) => {
    if (picked.length === 0) return;
    const result = await attach(picked);
    setFiles(result.attached);
    setRefused(result.refused);
  };
  const clear = () => {
    setText('');
    setFiles([]);
    setRefused(null);
    setShared(null);
  };
  const submit = (event?: FormEvent, what = '') => {
    event?.preventDefault();
    if (!ready) return;
    void send({ text: [what, text.trim()].filter(Boolean).join(': '), ...(files.length ? { files } : {}) });
    clear();
  };
  const onKey = (event: KeyboardEvent) => {
    // On a phone the return key makes a new line: there is a button to send.
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && window.matchMedia('(pointer: fine)').matches) submit(event);
  };
  const onPaste = (event: ClipboardEvent) => {
    const pasted = [...event.clipboardData.files];
    if (pasted.length === 0) return;
    event.preventDefault();
    void add(pasted);
  };

  if (phase === 'listening' && !open)
    return (
      <div className="composer composer--listening">
        <button type="button" className="icon" aria-label="Cancelar" onClick={listenCancel}>
          <X aria-hidden="true" />
        </button>
        <Level className="wave" />
        <span className="composer__hint">Se envía solo cuando te callas</span>
        <MicButton className="composer__mic" />
      </div>
    );

  return (
    <form className="composer" onSubmit={submit}>
      {(files.length > 0 || refused) && (
        <p className="composer__files" role="status">
          {files.map((file) => file.name).join(', ')} {refused}
          <button type="button" className="link" onClick={clear}>
            Quitar
          </button>
        </p>
      )}
      {!shared && !text.trim() && foodChips(files).length > 0 && (
        <div className="chips composer__what" role="group" aria-label="Qué hago con esta foto">
          {foodChips(files).map((what) => (
            <button key={what} type="button" className="chip" onClick={() => submit(undefined, what)}>
              {chipLabel(what)}
            </button>
          ))}
        </div>
      )}
      {shared && ready && (
        <div className="chips composer__what" role="group" aria-label="Qué hago con esto">
          {WHAT_FOR[shared].map((what) => (
            <button key={what} type="button" className="chip" onClick={() => submit(undefined, what)}>
              {what}
            </button>
          ))}
        </div>
      )}
      <button type="button" className="icon" aria-label="Adjuntar foto o PDF" onClick={() => picker.current?.click()}>
        <Paperclip aria-hidden="true" />
      </button>
      <input
        ref={picker}
        type="file"
        accept="image/*,application/pdf"
        multiple
        hidden
        onChange={(event) => {
          void add([...(event.target.files ?? [])]);
          event.target.value = '';
        }}
      />
      <textarea
        className="composer__text"
        aria-label="Escribe a Helen"
        placeholder={open ? 'Habla cuando quieras, o escribe' : 'Escríbele lo que sea'}
        rows={1}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onFocus={wake}
        onKeyDown={onKey}
        onPaste={onPaste}
        enterKeyHint="enter"
      />
      {ready && (
        <button type="submit" className="icon icon--send" aria-label="Enviar">
          <ArrowUp aria-hidden="true" />
        </button>
      )}
      {/* With a photo he can say what it is for. */}
      {!text.trim() && <MicButton className="composer__mic" />}
    </form>
  );
}
