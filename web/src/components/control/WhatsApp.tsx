'use client';

import { useEffect, useState } from 'react';

import { ChevronDown, PenLine, Trash } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { HelenState, Talk } from '@/lib/contract';
import { ago } from '@/lib/dates';
import { tellPhone } from '@/lib/whatsapp';

import { useData } from '../HelenProvider';
import TalkCard from '../TalkCard';
import WaitingCard from '../WaitingCard';
import WhoTo from '../WhoTo';

/** Who waits for an answer and the conversations he has open here. */
export default function WhatsApp({ state: { whatsapp } }: { state: HelenState }) {
  const { act } = useData();
  const now = useNow();
  const [open, setOpen] = useState<{ phone: string; name: string } | null>(null);
  const [picking, setPicking] = useState(false);
  // A notice or a card opens the conversation of whoever it is about.
  useEffect(() => {
    const phone = /^#whatsapp=(\+\d{6,15})$/.exec(window.location.hash)?.[1];
    if (phone) setOpen({ phone, name: whatsapp?.talks.find((talk) => talk.phone === phone)?.name ?? whatsapp?.waiting.find((item) => item.phone === phone)?.name ?? tellPhone(phone) });
    // Only on the way in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!whatsapp?.linked)
    return (
      <p className="empty">
        Para escribir desde aquí, ver lo que te contestan y saber a quién has dejado sin responder, vincula WhatsApp en un ordenador tuyo con <code>helen assistant whatsapp start</code>.
      </p>
    );
  const { waiting, talks, look } = whatsapp;
  const [mine, quiet] = [waiting.filter(({ seldom }) => !seldom), waiting.filter(({ seldom }) => seldom)];
  const shown: Talk | null = open && (talks.find(({ phone }) => phone === open.phone) ?? { ...open, lines: [], at: '' });
  const others = talks.filter(({ phone }) => phone !== open?.phone);
  return (
    <>
      {shown && <TalkCard key={shown.phone} talk={shown} onClose={() => setOpen(null)} />}
      <section>
        <div className="headed">
          <h2>Sin contestar</h2>
          <button type="button" className="chip" aria-expanded={picking} onClick={() => setPicking(!picking)}>
            <PenLine aria-hidden="true" /> Escribir a alguien
          </button>
        </div>
        {picking && (
          <div className="letter">
            <WhoTo
              via="whatsapp"
              choose={(phone, name) => {
                const full = phone.replace(/[\s().-]/g, '').replace(/^00/, '+').replace(/^(?=[6789]\d{8}$)/, '+34');
                setOpen({ phone: full, name: name ?? tellPhone(full) });
                setPicking(false);
              }}
            />
          </div>
        )}
        {mine.length === 0 && <p className="empty">{look ? 'Nadie espera respuesta tuya.' : 'No lo estoy mirando.'}</p>}
        {mine.map((item) => (
          <WaitingCard key={item.phone} item={item} answer={() => setOpen({ phone: item.phone, name: item.name ?? tellPhone(item.phone) })} />
        ))}
        {quiet.length > 0 && (
          <details className="fold">
            <summary>
              A quien no sueles contestar ({quiet.length}) <ChevronDown aria-hidden="true" />
            </summary>
            {quiet.map((item) => (
              <WaitingCard key={item.phone} item={item} answer={() => setOpen({ phone: item.phone, name: item.name ?? tellPhone(item.phone) })} />
            ))}
          </details>
        )}
      </section>
      <section>
        <h2>Conversaciones aquí</h2>
        {others.length === 0 && !shown && <p className="empty">Cuando escribas a alguien desde aquí, verás su respuesta en este sitio.</p>}
        <ul className="plain">
          {others.map((talk) => (
            <li key={talk.phone}>
              <button type="button" className="plain__two talk__open" onClick={() => setOpen(talk)}>
                {talk.name}
                <small>
                  {talk.lines.length ? `${talk.lines.at(-1)!.mine ? 'Tú: ' : ''}${talk.lines.at(-1)!.text}`.slice(0, 80) : 'Sin mensajes todavía'}, {ago(talk.at, now)}
                </small>
              </button>
              {talk.fresh ? <span className="count" aria-label={`${talk.fresh} sin leer`}>{talk.fresh}</span> : null}
              <button type="button" className="icon" aria-label={`Quitar de aquí la conversación con ${talk.name}`} onClick={() => void act({ action: 'talk', phone: talk.phone, do: 'quitar' })}>
                <Trash aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        {shown && (
          <label className="switch">
            <span>
              Ver aquí todo lo que escriba {shown.name}
              <small>Si no, solo lo que conteste en los siete días siguientes a tu último mensaje.</small>
            </span>
            <input type="checkbox" role="switch" checked={Boolean(shown.follow)} onChange={({ target }) => void act({ action: 'talk', phone: shown.phone, name: shown.name, do: target.checked ? 'seguir' : 'soltar' })} />
          </label>
        )}
      </section>
      <section>
        <h2>Avisos</h2>
        <label className="switch">
          <span>
            Decirme a quién dejo sin contestar
            <small>Lo mira tu ordenador. Aquí solo llega quién, cuántos mensajes y desde cuándo, nunca lo que dicen. Aprendo cuánto sueles tardar con cada uno.</small>
          </span>
          <input type="checkbox" role="switch" checked={look} onChange={({ target }) => void act({ action: 'lookAtWhatsApp', on: target.checked })} />
        </label>
      </section>
    </>
  );
}
