'use client';

import { useEffect, useId, useRef, useState } from 'react';

import Link from 'next/link';

import { ExternalLink, Mail, MessageCircle, Search, Send } from 'lucide-react';

import type { Draft, Found } from '@/lib/contract';

import { useData } from './HelenProvider';

/** The same message in the app it belongs to, for when Helen cannot send it herself. */
function outside({ via, to, subject, body }: Draft): string {
  const text = encodeURIComponent(body);
  if (via === 'whatsapp') return `https://wa.me/${to.replace(/\D/g, '')}?text=${text}`;
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject ?? '')}&body=${text}`;
}

const isPhone = (text: string) => /^\+?[\d\s().-]{9,20}$/.test(text) && text.replace(/\D/g, '').length >= 9;
const isMail = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);

/** Who it goes to: one of the people it can be, somebody he looks for, or an address he writes. */
function WhoTo({ draft, choose, busy }: { draft: Draft; choose: (to: string, name?: string) => void; busy: boolean }) {
  const { act, state } = useData();
  const mail = draft.via === 'gmail';
  const [words, setWords] = useState('');
  const [found, setFound] = useState<Found[] | null>(draft.options ?? null);
  const id = useId();
  const asked = useRef(0);

  // Without anything written, the ones it can be; or the ones he writes to.
  useEffect(() => {
    const turn = (asked.current += 1);
    if (!words.trim() && draft.options) return setFound(draft.options);
    const timer = setTimeout(() => {
      void act({ action: 'people', q: words.trim(), via: draft.via }, undefined, () => {}).then((done) => {
        if (done?.people && turn === asked.current) setFound(done.people);
      });
    }, words ? 250 : 0);
    return () => clearTimeout(timer);
  }, [act, words, draft.options, draft.via]);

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
            if (exact) choose(written, draft.toName);
            else if (found?.length === 1) choose(found[0]!.to, found[0]!.name);
          }} />
      </label>
      <ul id={id} className="letter__people" aria-label="Personas">
        {exact && (
          <li>
            <button type="button" disabled={busy} onClick={() => choose(written, draft.toName)}>
              <strong>{written}</strong>
              <small>{draft.toName ? `Guardarlo como ${draft.toName}` : 'Usar este'}</small>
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

export default function DraftCard({ draft }: { draft: Draft }) {
  const { act, state: data } = useData();
  const [message, setMessage] = useState(draft);
  const [state, setState] = useState<'draft' | 'moving' | 'sending' | 'queued' | 'sent'>(draft.status);
  const [picking, setPicking] = useState(!draft.to);
  const mail = message.via === 'gmail';
  const who = message.toName ?? message.to;
  const froms = (mail && data?.mail?.flatMap(({ email, name, aliases = [] }) => [{ address: email, name }, ...aliases.map((address) => ({ address, name }))])) || [];

  const send = async () => {
    setState('sending');
    const done = await act({ action: 'send', draft: message });
    setState(!done ? 'draft' : done.queued ? 'queued' : 'sent');
  };
  const change = async (what: { to?: string; name?: string; from?: string }) => {
    setState('moving');
    const done = await act({ action: 'address', draft: message, ...what });
    if (done?.draft) setMessage(done.draft);
    if (done?.draft?.to) setPicking(false);
    setState('draft');
  };

  if (state === 'sent' || state === 'queued')
    return (
      <div className="letter letter--sent">
        <Send aria-hidden="true" /> <p>{state === 'sent' ? `Enviado a ${who}.` : `Lo está enviando tu ordenador a ${who}. Si falla, te aviso.`}</p>
      </div>
    );
  return (
    <form
      className="letter"
      aria-label={mail ? 'Correo por enviar' : 'WhatsApp por enviar'}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <p className="letter__to">
        {mail ? <Mail aria-hidden="true" /> : <MessageCircle aria-hidden="true" />}
        <span>
          Para <strong>{who || 'quien elijas'}</strong>
          {message.to && message.to !== who && <small>{message.to}</small>}
        </span>
        {message.to && (
          <button type="button" className="link" aria-expanded={picking} onClick={() => setPicking(!picking)}>
            {picking ? 'Dejarlo así' : 'Cambiar'}
          </button>
        )}
      </p>
      {picking && <WhoTo draft={message} busy={state === 'moving'} choose={(to, name) => void change({ to, ...(name ? { name } : {}) })} />}
      {froms.length > 1 && (
        <label className="letter__from">
          Desde
          <select value={message.from} disabled={state === 'moving'} onChange={(event) => void change({ from: event.target.value })}>
            {froms.map(({ address, name }) => (
              <option key={address} value={address}>
                {name}: {address}
              </option>
            ))}
          </select>
        </label>
      )}
      {mail && <input className="letter__subject" aria-label="Asunto" value={message.subject ?? ''} onChange={(event) => setMessage({ ...message, subject: event.target.value })} required />}
      <textarea className="letter__body" aria-label="Mensaje" value={message.body} onChange={(event) => setMessage({ ...message, body: event.target.value })} required />
      <div className="letter__foot">
        {message.direct ? (
          <button type="submit" className="button button--main" disabled={state !== 'draft'}>
            <Send aria-hidden="true" /> {state === 'sending' ? 'Enviando…' : 'Enviar'}
          </button>
        ) : (
          <a className="button button--main" href={outside(message)} target="_blank" rel="noreferrer">
            <ExternalLink aria-hidden="true" /> Abrir en {mail ? 'el correo' : 'WhatsApp'}
          </a>
        )}
        {mail && !message.direct && !froms.length && (
          <small>
            Sale desde la cuenta que tengas puesta en tu app de correo. Para elegirla aquí,{' '}
            <Link className="link" href="/settings#google">
              conecta tus cuentas
            </Link>
            .
          </small>
        )}
      </div>
    </form>
  );
}
