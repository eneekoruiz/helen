'use client';

import Link from 'next/link';

import { ExternalLink, MessageCircle, Mic } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { HelenState, Unanswered } from '@/lib/contract';
import { chatLink, forgotten, pile, sinceWhen, tellPhone } from '@/lib/whatsapp';

import { useData } from './HelenProvider';

const without = (phone: string) => (state: HelenState): HelenState => ({ ...state, ...(state.whatsapp ? { whatsapp: { ...state.whatsapp, waiting: state.whatsapp.waiting.filter((item) => item.phone !== phone) } } : {}) });

/** Somebody he has left without an answer on WhatsApp. What they said is only in his phone. */
export default function WaitingCard({ item, answer }: { item: Unanswered; /** Where he answers. Without it, a link to Control. */ answer?: () => void }) {
  const { act } = useData();
  const now = useNow();
  const { phone, audios, since, asks, seldom } = item;
  const name = item.name ?? tellPhone(phone);
  const Icon = audios ? Mic : MessageCircle;
  return (
    <section className="errand" data-status={forgotten(item, now) ? 'needs_you' : 'active'} aria-label={`${name} espera respuesta`}>
      <Icon className="errand__mark" aria-hidden="true" />
      <div className="errand__body">
        <div className="errand__top">
          <h3>{name}</h3>
          <a className="icon" href={chatLink(phone)} target="_blank" rel="noreferrer" aria-label={`Abrir la conversación con ${name} en WhatsApp`}>
            <ExternalLink aria-hidden="true" />
          </a>
        </div>
        <p>
          Te ha mandado {pile(item)}
          {asks ? ' y te pregunta algo' : ''}.
        </p>
        <p className="errand__stage">
          Sin contestar {sinceWhen(since, now)}
          {seldom ? '. De esta persona no te aviso' : ''}
        </p>
        <div className="chips">
          {answer ? (
            <button type="button" className="chip" onClick={answer}>
              Contestar<span className="sr"> a {name}</span>
            </button>
          ) : (
            <Link className="chip" href={`/control#whatsapp=${phone}`}>
              Contestar<span className="sr"> a {name}</span>
            </Link>
          )}
          <button type="button" className="chip" onClick={() => void act({ action: 'talk', phone, do: 'luego' }, without(phone)).then((ok) => ok && toast(`Te lo recuerdo luego: ${name}`))}>
            Luego<span className="sr">, {name}</span>
          </button>
          <button type="button" className="chip" onClick={() => void act({ action: 'talk', phone, do: 'no' }, without(phone))}>
            No hace falta<span className="sr"> contestar a {name}</span>
          </button>
          {seldom && (
            <button type="button" className="chip" onClick={() => void act({ action: 'talk', phone, do: 'avisar' })}>
              Volver a avisarme<span className="sr"> de {name}</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
