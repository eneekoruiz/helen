'use client';

import { useState } from 'react';

import Link from 'next/link';

import { AlarmClock, ChevronRight, CloudFog, CloudLightning, CloudRain, CloudSun, ExternalLink, Eye, Globe, Mail, MessageCircle, Phone, Repeat, Send, ShoppingBasket, Snowflake, Sun } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { Card, Draft, EmergencyPlan, Errand, Proposal, RecipeSummary, TaskItem } from '@/lib/contract';
import { ago, clock, dayHeading, when } from '@/lib/dates';
import { undone } from '@/lib/greeting';
import { euros } from '@/lib/money';

import Bars from './comida/Bars';
import Day from './comida/Day';
import Eaten from './comida/Eaten';
import Entries from './cuadernos/Entries';
import DeviceCard from './DeviceCard';
import Lines from './finanzas/Lines';
import { useData, useTalk } from './HelenProvider';
import { useRecordatorios } from './Recordatorios';
import TaskSheet from './TaskSheet';

const DID = { created: 'Apuntado', completed: 'Hecho', updated: 'Cambiado', deleted: 'Borrado', found: '' } as const;

/** The question she will not act on until he answers. It is not written twice when it is all she has said. */
export function Ask({ ask, said }: { ask: Proposal; said?: string }) {
  const { send } = useTalk();
  return (
    <div className="ask" role="group" aria-label={ask.question}>
      {said?.trim() !== ask.question && <p className="ask__question">{ask.question}</p>}
      {ask.detail && <p className="ask__detail">{ask.detail}</p>}
      <div className="ask__answers">
        <button type="button" className="button button--main" onClick={() => void send({ text: ask.confirm, confirm: { id: ask.id, ok: true } })}>
          {ask.confirm}
        </button>
        <button type="button" className="button" onClick={() => void send({ text: ask.cancel, confirm: { id: ask.id, ok: false } })}>
          {ask.cancel}
        </button>
      </div>
    </div>
  );
}

/** The same message in the app it belongs to, for when Helen cannot send it herself. */
function outside({ via, to, subject, body }: Draft): string {
  const text = encodeURIComponent(body);
  if (via === 'whatsapp') return `https://wa.me/${to.replace(/\D/g, '')}?text=${text}`;
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject ?? '')}&body=${text}`;
}

function DraftCard({ draft }: { draft: Draft }) {
  const { act } = useData();
  const [message, setMessage] = useState(draft);
  const [state, setState] = useState<'draft' | 'sending' | 'queued' | 'sent'>(draft.status);
  const mail = draft.via === 'gmail';
  const who = [draft.toName, draft.to].filter(Boolean).join(', ');
  const send = async () => {
    setState('sending');
    const done = await act({ action: 'send', draft: message });
    setState(!done ? 'draft' : done.queued ? 'queued' : 'sent');
  };
  if (state === 'sent' || state === 'queued')
    return (
      <div className="letter letter--sent">
        <Send aria-hidden="true" /> <p>{state === 'sent' ? `Enviado a ${draft.toName ?? draft.to}.` : `Lo está enviando tu ordenador a ${draft.toName ?? draft.to}. Si falla, te aviso.`}</p>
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
        {mail ? <Mail aria-hidden="true" /> : <MessageCircle aria-hidden="true" />} Para <strong>{who}</strong>
      </p>
      {mail && <input className="letter__subject" aria-label="Asunto" value={message.subject ?? ''} onChange={(event) => setMessage({ ...message, subject: event.target.value })} required />}
      <textarea className="letter__body" aria-label="Mensaje" value={message.body} onChange={(event) => setMessage({ ...message, body: event.target.value })} required />
      <div className="letter__foot">
        {draft.direct ? (
          <button type="submit" className="button button--main" disabled={state === 'sending'}>
            <Send aria-hidden="true" /> {state === 'sending' ? 'Enviando…' : 'Enviar'}
          </button>
        ) : (
          <a className="button button--main" href={outside(message)} target="_blank" rel="noreferrer">
            <ExternalLink aria-hidden="true" /> Abrir en {mail ? 'el correo' : 'WhatsApp'}
          </a>
        )}
      </div>
    </form>
  );
}

export function EmergencyCard({ plan }: { plan: EmergencyPlan }) {
  const { act } = useData();
  return (
    <section className="note" aria-label={`Plan de emergencia: ${plan.list}`}>
      <h3>{!plan.active && (plan.daysSinceLast ?? 0) > 1 ? `Llevas ${plan.daysSinceLast} días sin ${undone(plan)}` : `Plan de emergencia: ${plan.list.toLowerCase()}`}</h3>
      <p>
        {plan.active
          ? 'Solo lo imprescindible. Lo demás puede esperar.'
          : plan.daysLeft > 0
            ? `Te ${plan.daysLeft === 1 ? 'queda un día' : `quedan ${plan.daysLeft} días`} este mes. Con esto cumples:`
            : 'Es el último día del mes. Con esto cumples:'}
      </p>
      <TaskSheet tasks={plan.essentials} showList={false} label="Lo imprescindible" />
      <button type="button" className={plan.active ? 'button' : 'button button--ink'} onClick={() => void act({ action: 'emergency', listId: plan.listId, active: !plan.active })}>
        {plan.active ? 'Salir del plan' : 'Empezar ahora'}
      </button>
    </section>
  );
}

const VIA = { whatsapp: MessageCircle, llamada: Phone, navegador: Globe } as const;
const STAGE: Record<Errand['status'], string> = { active: 'En ello', waiting: 'Esperando respuesta', needs_you: 'Te necesita', done: 'Hecho', failed: 'No ha salido', cancelled: 'Cancelado' };

export function ErrandCard({ errand }: { errand: Errand }) {
  const { act } = useData();
  const now = useNow();
  const Icon = errand.kind === 'compra' ? ShoppingBasket : VIA[errand.via];
  const open = errand.status === 'active' || errand.status === 'waiting' || errand.status === 'needs_you';
  return (
    <section className="errand" data-status={errand.status} aria-label={errand.title}>
      <Icon className="errand__mark" aria-hidden="true" />
      <div className="errand__body">
        <h3>{errand.title}</h3>
        <p className="errand__stage">
          {STAGE[errand.status]}, {ago(errand.updatedAt, now)}
        </p>
        <p>{errand.at && errand.status === 'done' ? `${errand.detail} Es ${when(errand.at, false, now)}.` : errand.detail}</p>
        {errand.basket && (
          <details>
            <summary>
              {errand.basket.added.length} en el carro{errand.basket.total ? `, ${euros(errand.basket.total * 100)}` : ''}
            </summary>
            <ul>
              {errand.basket.added.map((item) => (
                <li key={item.product}>
                  {item.product}
                  {item.price ? `, ${euros(item.price * 100)}` : ''}
                </li>
              ))}
            </ul>
          </details>
        )}
        {errand.basket && errand.basket.missing.length > 0 && <p>No he encontrado: {errand.basket.missing.join(', ')}.</p>}
        <div className="chips">
          {errand.link && (
            <a className="chip" href={errand.link} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden="true" /> {errand.kind === 'compra' ? 'Revisar y pagar' : 'Abrir'}
            </a>
          )}
          {open && (
            <button type="button" className="chip chip--danger" onClick={() => void act({ action: 'cancelErrand', id: errand.id })}>
              Déjalo
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

const quantity = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

export function RecipeCard({ recipe, open = true }: { recipe: RecipeSummary; open?: boolean }) {
  const { send } = useTalk();
  const steps = recipe.instructions.split(/\s*\d+\.\s+/).filter(Boolean);
  return (
    <details className="recipe" open={open}>
      <summary>
        <span className="recipe__name">{recipe.name}</span>
        <span className="recipe__facts">
          {recipe.kcal} kcal, {recipe.protein} g de proteína
        </span>
      </summary>
      <ul className="recipe__list">
        {recipe.ingredients.map((item) => (
          <li key={item.name}>
            <span>{item.name}</span> <span>{`${quantity.format(item.amount)} ${item.unit}`}</span>
          </li>
        ))}
      </ul>
      <ol className="recipe__steps">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <div className="chips">
        <button type="button" className="chip" onClick={() => void send({ text: `Añade a la compra lo que haga falta para ${recipe.name}` })}>
          <ShoppingBasket aria-hidden="true" /> A la compra
        </button>
        <button type="button" className="chip" onClick={() => void send({ text: `He comido ${recipe.name}` })}>
          Me lo he comido
        </button>
      </div>
    </details>
  );
}

/** What she has just deleted, with the way back. */
function Gone({ tasks }: { tasks: TaskItem[] }) {
  const { act } = useData();
  const [back, setBack] = useState<string[]>([]);
  return (
    <ul className="plain">
      {tasks.map((task) => (
        <li key={task.id}>
          <span>{back.includes(task.id) ? task.title : <s>{task.title}</s>}</span>
          {back.includes(task.id) ? (
            <span className="plain__side">recuperada</span>
          ) : (
            <button type="button" className="chip" onClick={() => void act({ action: 'restore', id: task.id }).then((ok) => ok && setBack((ids) => [...ids, task.id]))}>
              Recuperar
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Where they are in his app: that one, the list they are all in, or the day. */
const placeOf = (tasks: TaskItem[]): string => (tasks.length === 1 ? `tarea:${tasks[0]!.id}` : new Set(tasks.map(({ listId }) => listId)).size === 1 ? `lista:${tasks[0]!.listId}` : 'hoy');

function InApp({ place }: { place: string }) {
  const openApp = useRecordatorios();
  return (
    openApp && (
      <button type="button" className="link card__more" onClick={() => openApp(place)}>
        Verlo en Recordatorios
      </button>
    )
  );
}

const SKY = { sol: Sun, nubes: CloudSun, lluvia: CloudRain, tormenta: CloudLightning, nieve: Snowflake, niebla: CloudFog } as const;

export default function CardView({ card }: { card: Card }) {
  const now = useNow();
  switch (card.kind) {
    case 'tasks':
      return (
        <section className="card" data-did={card.action} aria-label={card.title}>
          <h3 className="card__title">{[DID[card.action], card.title].filter(Boolean).join(' ')}</h3>
          {card.action === 'deleted' ? <Gone tasks={card.items} /> : <TaskSheet tasks={card.items} />}
          {card.action !== 'deleted' && <InApp place={placeOf(card.items)} />}
        </section>
      );
    case 'events':
      return (
        <section className="card" data-did={card.action} aria-label={card.title}>
          <h3 className="card__title">{card.title}</h3>
          <TaskSheet tasks={[]} events={card.items} />
        </section>
      );
    case 'recipe':
      return <RecipeCard recipe={card.recipe} />;
    case 'meals':
      return (
        <section className="card" aria-label={card.title}>
          <h3 className="card__title">{card.title}</h3>
          <Eaten meals={card.items} />
        </section>
      );
    case 'diet':
      return (
        <section className="card" aria-label={card.title}>
          <h3 className="card__title">{card.title}</h3>
          {card.from === card.to ? <Day day={card.from} only={card.moment} heading="h4" /> : <Bars from={card.from} to={card.to} />}
          <Link className="card__more" href="/recipes">
            Ver en Comida
          </Link>
        </section>
      );
    case 'recap':
      return (
        <Link className="card card--recap" href={`/repaso/${card.recap.id}`}>
          <strong>{card.recap.title}</strong>
          <span>{card.recap.when}</span>
          <ChevronRight aria-hidden="true" />
        </Link>
      );
    case 'agents':
      return card.devices.map((device) => <DeviceCard key={device.id} device={device} brief />);
    case 'emergency':
      return <EmergencyCard plan={card.plan} />;
    case 'errand':
      return <ErrandCard errand={card.errand} />;
    case 'draft':
      return <DraftCard draft={card.draft} />;
    case 'watch':
      return (
        <p className="line">
          <Eye aria-hidden="true" /> Vigilando «{card.watch.what}» {card.watch.every === 'hour' ? 'cada hora' : 'cada día'}.
        </p>
      );
    case 'timer':
      return (
        <p className="line">
          <AlarmClock aria-hidden="true" /> {card.timer.label}: te aviso a las {clock(card.timer.endsAt)}.
        </p>
      );
    case 'automation':
      return (
        <p className="line">
          <Repeat aria-hidden="true" /> {card.automation.name}
          {card.automation.nextAt ? `: la próxima, ${when(card.automation.nextAt, false, now)}` : ''}. Se cambia en Control.
        </p>
      );
    case 'money':
      return (
        <section className="card" aria-label={card.title}>
          <h3 className="card__title">{card.title}</h3>
          {card.movements && <Lines movements={card.movements} gone={card.gone} />}
          {card.lines && (
            <ul className="plain">
              {card.lines.map(({ name, amount, note }) => (
                <li key={name}>
                  <span>{name}</span>
                  {note && <span className="plain__side">{note}</span>}
                  {amount !== undefined && <span>{amount < 0 ? `−${euros(-amount)}` : euros(amount)}</span>}
                </li>
              ))}
            </ul>
          )}
          <Link className="card__more" href="/finanzas">
            Ver en Finanzas
          </Link>
        </section>
      );
    case 'log':
      return (
        <section className="card" aria-label={card.title}>
          <h3 className="card__title">{card.title}</h3>
          {card.entries.length > 0 && <Entries book={card.book} entries={card.entries} gone={card.gone} />}
          <Link className="card__more" href={`/control#cuaderno=${encodeURIComponent(card.book.id)}`}>
            Ver el cuaderno
          </Link>
        </section>
      );
    case 'weather':
      return (
        <section className="card" aria-label={`El tiempo en ${card.place}`}>
          <h3 className="card__title">{card.place}</h3>
          <ul className="sky">
            {card.days.map((day) => {
              const Icon = SKY[day.sky];
              return (
                <li key={day.date}>
                  <span>{dayHeading(day.date, now)}</span>
                  <Icon aria-label={day.sky} />
                  <span>
                    {Math.round(day.min)}° / {Math.round(day.max)}°
                  </span>
                  <span>{day.rain} % de lluvia</span>
                </li>
              );
            })}
          </ul>
        </section>
      );
    case 'lines':
      return (
        <section className="card" aria-label={card.title}>
          <h3 className="card__title">{card.title}</h3>
          <ul className="plain">
            {card.lines.map(({ name, note, value }, index) => (
              <li key={index}>
                <span className="plain__two">
                  {name}
                  {note && <small>{note}</small>}
                </span>
                {value && <span>{value}</span>}
              </li>
            ))}
          </ul>
          {card.place && <InApp place={card.place} />}
        </section>
      );
    case 'files':
      return (
        <section className="card" aria-label={card.title}>
          <h3 className="card__title">{card.title}</h3>
          <ul className="plain">
            {card.items.map((file) => (
              <li key={file.id}>
                <a className="plain__two file" href={file.url} target="_blank" rel="noreferrer">
                  <span className="link">{file.name}</span>
                  <small>{file.note}</small>
                </a>
              </li>
            ))}
          </ul>
        </section>
      );
    case 'link':
      return (
        <a className="button button--main" href={card.href} target="_blank" rel="noreferrer">
          <ExternalLink aria-hidden="true" /> {card.label}
        </a>
      );
  }
}
