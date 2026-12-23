'use client';

import { CalendarClock, ExternalLink, Mail, MessageCircle, Package, ReceiptText, Repeat, Undo2, UserPlus, type LucideIcon } from 'lucide-react';

import { useAsk } from '@/hooks/useAsk';
import { useNow } from '@/hooks/useNow';
import type { HelenState, MailRule, Matter, MatterDo, MatterKind } from '@/lib/contract';
import { ago, dayName, daysFrom } from '@/lib/dates';
import { ALONE, choices, leftAs, pressing, ruleFor } from '@/lib/matters';
import { euros } from '@/lib/money';

import { useData } from './HelenProvider';

const ICON: Record<MatterKind, LucideIcon> = { suscripcion: Repeat, invitacion: UserPlus, factura: ReceiptText, plazo: CalendarClock, entrega: Package, respuesta: MessageCircle };
/** What it says while the server answers with the rest: which day, how much. */
const MEANWHILE: Record<MatterDo, string> = { recordar: 'Te lo recuerdo', gasto: 'En tus gastos', archivar: 'Archivado', hecho: 'Hecho' };

const change = (id: string, outcome: string | undefined) => (state: HelenState): HelenState => ({
  ...state,
  ...(state.inbox ? { inbox: { ...state.inbox, matters: state.inbox.matters.map((matter) => (matter.id === id ? { ...matter, outcome, doneAt: outcome && new Date().toISOString() } : matter)) } } : {}),
});

function date(due: string, now: Date): string {
  const days = daysFrom(`${due}T12:00:00`, now);
  const day = dayName(`${due}T12:00:00`, now);
  return days < 0 ? `Era ${day}` : days > 1 ? `${day.charAt(0).toUpperCase()}${day.slice(1)}, en ${days} días` : `${day.charAt(0).toUpperCase()}${day.slice(1)}`;
}

/** Something of his mail with what he can do about it or, once decided, what was done and how to take it back. */
export default function MatterCard({ matter: said }: { matter: Matter }) {
  const { act, state } = useData();
  // In the conversation it stays as it was when she said it: what counts is how it is now.
  const matter = state?.inbox?.matters.find(({ id }) => id === said.id) ?? said;
  const ask = useAsk();
  const now = useNow();
  const { id, account, kind, who, address, what, amount, due, link, at, outcome, doneAt, alone } = matter;
  const Icon = ICON[kind];
  const rule = ruleFor(matter, state?.inbox?.rules ?? []);
  const again = (['recordar', 'gasto', 'archivar'] as const).find((one) => outcome?.startsWith(one === 'archivar' ? leftAs(kind) : MEANWHILE[one])) as MailRule['do'] | undefined;
  const mail = `https://mail.google.com/mail/u/${account}/#all/${id}`;
  return (
    <section className="errand" data-status={outcome ? 'done' : pressing(matter, now) ? 'needs_you' : 'active'} aria-label={`${who}: ${what}`}>
      <Icon className="errand__mark" aria-hidden="true" />
      <div className="errand__body">
        <div className="errand__top">
          <h3>{who}</h3>
          <a className="icon" href={mail} target="_blank" rel="noreferrer" aria-label={`Ver el correo de ${who}`}>
            <Mail aria-hidden="true" />
          </a>
        </div>
        <p>
          {what}
          {amount ? `, ${euros(amount)}` : ''}
        </p>
        <p className="errand__stage">{outcome ? `${outcome}${doneAt ? `, ${ago(doneAt, now)}` : ''}${alone ? '. Lo he hecho sola' : ''}` : due ? date(due, now) : `Llegó ${ago(at, now)}`}</p>
        <div className="chips">
          {outcome ? (
            <>
              <button type="button" className="chip" onClick={() => void act({ action: 'matter', id, do: 'reabrir' }, change(id, undefined))}>
                <Undo2 aria-hidden="true" /> Deshacer
              </button>
              {again && !rule && (
                <button type="button" className="chip" onClick={() => void act({ action: 'mailRule', rule: { from: address, who, kind, do: again } })}>
                  <Repeat aria-hidden="true" /> Siempre así
                  <span className="sr"> con {who}</span>
                </button>
              )}
              {rule && !alone && <span className="errand__stage">Con los próximos, {ALONE[rule.do]}.</span>}
            </>
          ) : (
            <>
              {link && (
                <a className="chip" href={link} target="_blank" rel="noreferrer">
                  <ExternalLink aria-hidden="true" /> {kind === 'invitacion' ? 'Aceptar' : kind === 'suscripcion' ? 'Gestionarla' : 'Verla'} en {new URL(link).hostname.replace(/^www\./, '')}
                </a>
              )}
              {kind === 'respuesta' && (
                <button type="button" className="chip" onClick={() => ask(`Contesta al correo de ${who}: ${what}`)}>
                  <MessageCircle aria-hidden="true" /> Contestar
                </button>
              )}
              {choices(matter).map(({ do: decision, label }) => (
                <button key={decision} type="button" className="chip" onClick={() => void act({ action: 'matter', id, do: decision }, change(id, decision === 'archivar' ? leftAs(kind) : MEANWHILE[decision]))}>
                  {label}
                </button>
              ))}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
