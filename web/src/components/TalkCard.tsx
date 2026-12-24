'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';

import { ExternalLink, MessageCircle, Send, X } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { HelenState, Talk, TalkLine } from '@/lib/contract';
import { clock, dayHeading } from '@/lib/dates';
import { chatLink } from '@/lib/whatsapp';

import { useData } from './HelenProvider';

const withTalk = (phone: string, change: (talk: Talk) => Talk) => (state: HelenState): HelenState => ({
  ...state,
  ...(state.whatsapp ? { whatsapp: { ...state.whatsapp, talks: state.whatsapp.talks.map((talk) => (talk.phone === phone ? change(talk) : talk)) } } : {}),
});
const STATE: Record<NonNullable<TalkLine['state']>, string> = { sending: 'enviándose', failed: 'no ha salido' };
/** While he waits for an answer it is looked at often; after that, when he comes back. */
const SOON = 10 * 60_000;

/** A WhatsApp conversation inside Helen: what has been said and where he answers. What he writes only goes out with his tap. */
export default function TalkCard({ talk: said, onClose }: { talk: Talk; onClose?: () => void }) {
  const { act, refresh, state } = useData();
  // In the conversation it stays as it was when she showed it: what counts is how it is now.
  const talk = state?.whatsapp?.talks.find(({ phone }) => phone === said.phone) ?? said;
  const now = useNow();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const end = useRef<HTMLOListElement>(null);
  const { phone, name, lines, fresh = 0 } = talk;
  const online = state?.whatsapp?.online;
  const lately = now.getTime() - Date.parse(talk.at) < SOON;

  useEffect(() => {
    end.current?.scrollTo({ top: end.current.scrollHeight });
  }, [lines.length]);
  useEffect(() => {
    if (fresh) void act({ action: 'talk', phone, do: 'visto' }, withTalk(phone, (one) => ({ ...one, fresh: 0 })), () => {});
  }, [act, fresh, phone]);
  useEffect(() => {
    if (!lately) return;
    const again = setInterval(() => document.visibilityState === 'visible' && void refresh(), 8000);
    return () => clearInterval(again);
  }, [lately, refresh]);

  const send = (event: FormEvent) => {
    event.preventDefault();
    const body = text.trim();
    if (!body) return;
    setSending(true);
    setText('');
    const line: TalkLine = { id: 'ahora', mine: true, text: body, at: new Date().toISOString(), state: 'sending' };
    void act({ action: 'talk', phone, name, do: 'escribir', text: body }, withTalk(phone, (one) => ({ ...one, lines: [...one.lines, line] }))).then((ok) => {
      setSending(false);
      if (!ok) setText(body);
    });
  };

  return (
    <div role="region" className="letter" aria-label={`WhatsApp con ${name}`}>
      <div className="letter__to">
        <MessageCircle aria-hidden="true" />
        <span>
          <strong>{name}</strong>
        </span>
        <a className="icon" href={chatLink(phone)} target="_blank" rel="noreferrer" aria-label={`Abrir la conversación con ${name} en WhatsApp`}>
          <ExternalLink aria-hidden="true" />
        </a>
        {onClose && (
          <button type="button" className="icon" aria-label="Cerrar la conversación" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        )}
      </div>
      {lines.length > 0 ? (
        <ol className="talk__lines" ref={end} tabIndex={0} aria-label="Mensajes">
          {lines.map((line, i) => (
            <li key={line.id} data-mine={line.mine || undefined}>
              {dayHeading(line.at, now) !== (i ? dayHeading(lines[i - 1]!.at, now) : '') && <p className="talk__day">{dayHeading(line.at, now)}</p>}
              <p className="talk__said">
                <span className="sr">{line.mine ? 'Tú: ' : `${name}: `}</span>
                {line.text}
                <small data-state={line.state}>
                  {clock(line.at)}
                  {line.state ? `, ${STATE[line.state]}` : ''}
                </small>
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="talk__none">Aquí verás lo que os escribáis desde ahora. Lo de antes está en tu WhatsApp.</p>
      )}
      {online ? (
        <form className="talk__write" onSubmit={send}>
          <textarea rows={1} value={text} onChange={(event) => setText(event.target.value)} aria-label={`Escribir a ${name}`} placeholder="Escribe un mensaje" maxLength={3000} />
          <button type="submit" className="icon" aria-label="Enviar" disabled={sending || !text.trim()}>
            <Send aria-hidden="true" />
          </button>
        </form>
      ) : (
        <p className="talk__none">
          Para enviar desde aquí hace falta un ordenador tuyo encendido con WhatsApp.{' '}
          <a className="link" href={chatLink(phone)} target="_blank" rel="noreferrer">
            Abrir en WhatsApp
          </a>
        </p>
      )}
    </div>
  );
}
