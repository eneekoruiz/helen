'use client';

import { useState } from 'react';

import Link from 'next/link';

import { ExternalLink, Mail, MessageCircle, Send } from 'lucide-react';

import type { Draft } from '@/lib/contract';

import { useData } from './HelenProvider';
import TalkCard from './TalkCard';
import WhoTo from './WhoTo';

/** The same message in the app it belongs to, for when Helen cannot send it herself. */
function outside({ via, to, subject, body }: Draft): string {
  const text = encodeURIComponent(body);
  if (via === 'whatsapp') return `https://wa.me/${to.replace(/\D/g, '')}?text=${text}`;
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject ?? '')}&body=${text}`;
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

  // Once it is on its way, the conversation takes its place: the answer comes there.
  const talk = !mail && (state === 'sent' || state === 'queued') && data?.whatsapp?.talks.find(({ phone }) => phone === message.to);
  if (talk) return <TalkCard talk={talk} />;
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
      {picking && <WhoTo via={message.via} options={draft.options} called={message.toName} busy={state === 'moving'} choose={(to, name) => void change({ to, ...(name ? { name } : {}) })} />}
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
