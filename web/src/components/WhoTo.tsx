'use client';

import { useEffect, useId, useRef, useState } from 'react';

import Link from 'next/link';

import { Search } from 'lucide-react';

import type { Draft, Found } from '@/lib/contract';

import { useData } from './HelenProvider';

const isPhone = (text: string) => /^\+?[\d\s().-]{9,20}$/.test(text) && text.replace(/\D/g, '').length >= 9;
const isMail = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);

interface Props {
  via: Draft['via'];
  /** Who it can be. Without them, the ones he writes to. */
  options?: Found[];
  /** What he has called them, to save the address he writes under that name. */
  called?: string;
  busy?: boolean;
  choose: (to: string, name?: string) => void;
}

/** Who it goes to: one of the people it can be, somebody he looks for, or an address he writes. */
export default function WhoTo({ via, options, called, choose, busy = false }: Props) {
  const { act, state } = useData();
  const mail = via === 'gmail';
  const [words, setWords] = useState('');
  const [found, setFound] = useState<Found[] | null>(options ?? null);
  const id = useId();
  const asked = useRef(0);

  // Without anything written, the ones it can be; or the ones he writes to.
  useEffect(() => {
    const turn = (asked.current += 1);
    if (!words.trim() && options) return setFound(options);
    const timer = setTimeout(() => {
      void act({ action: 'people', q: words.trim(), via }, undefined, () => {}).then((done) => {
        if (done?.people && turn === asked.current) setFound(done.people);
      });
    }, words ? 250 : 0);
    return () => clearTimeout(timer);
  }, [act, words, options, via]);

  const written = words.trim();
  const exact = mail ? isMail(written) : isPhone(written);
  return (
    <div className="letter__who">
      <label className="letter__search">
        <Search aria-hidden="true" />
        <span className="sr">{mail ? 'A quién va el correo' : 'A quién va el WhatsApp'}</span>
        <input value={words} onChange={(event) => setWords(event.target.value)} placeholder={mail ? 'Busca o escribe su correo' : 'Busca o escribe su número'} inputMode={mail ? 'email' : 'text'} autoCapitalize="none" autoComplete="off" spellCheck={false} aria-controls={id} disabled={busy}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            // Enter is for choosing who, not for sending.
            event.preventDefault();
            if (exact) choose(written, called);
            else if (found?.length === 1) choose(found[0]!.to, found[0]!.name);
          }} />
      </label>
      <ul id={id} className="letter__people" aria-label="Personas">
        {exact && (
          <li>
            <button type="button" disabled={busy} onClick={() => choose(written, called)}>
              <strong>{written}</strong>
              <small>{called ? `Guardarlo como ${called}` : 'Usar este'}</small>
            </button>
          </li>
        )}
        {found?.map(({ name, to, note }) => (
          <li key={to}>
            <button type="button" disabled={busy} onClick={() => choose(to, name)}>
              <strong>{name}</strong>
              <small>{[to, note].filter(Boolean).join(', ')}</small>
            </button>
          </li>
        ))}
      </ul>
      {found?.length === 0 && !exact && written && (
        <p className="letter__none">
          No encuentro a nadie así.{' '}
          {!state?.people?.count && (
            <Link className="link" href="/settings#contactos">
              Trae los contactos del móvil
            </Link>
          )}
        </p>
      )}
    </div>
  );
}
