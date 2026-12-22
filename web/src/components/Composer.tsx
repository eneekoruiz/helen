'use client';

import { useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';

import { ArrowUp, Paperclip, X } from 'lucide-react';

import { attach } from '@/lib/client/files';
import type { ChatRequest } from '@/lib/contract';

import { useData, useTalk } from './HelenProvider';
import Level from './Level';
import MicButton from './MicButton';

export default function Composer() {
  const { wake } = useData();
  const { phase, open, send, listenCancel } = useTalk();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<NonNullable<ChatRequest['files']>>([]);
  const [refused, setRefused] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const ready = text.trim() !== '' || files.length > 0;

  const add = async (picked: File[]) => {
    if (picked.length === 0) return;
    const result = await attach(picked);
    setFiles(result.attached);
    setRefused(result.refused);
  };
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!ready) return;
    void send({ text: text.trim(), ...(files.length ? { files } : {}) });
    setText('');
    setFiles([]);
    setRefused(null);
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
          <button type="button" className="link" onClick={() => (setFiles([]), setRefused(null))}>
            Quitar
          </button>
        </p>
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
      {ready ? (
        <button type="submit" className="icon icon--send" aria-label="Enviar">
          <ArrowUp aria-hidden="true" />
        </button>
      ) : (
        <MicButton className="composer__mic" />
      )}
    </form>
  );
}
