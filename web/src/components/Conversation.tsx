'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import Link from 'next/link';

import { ChevronDown, Paperclip, Sparkles } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import { toApprove } from '@/lib/ahora';
import { OF_PERSONA } from '@/lib/cara';
import type { Waiting } from '@/lib/client/shelf';
import type { Card, Channel, Turn } from '@/lib/contract';
import { clock, dayName, daysFrom } from '@/lib/dates';
import { greet, suggestions } from '@/lib/greeting';

import { ApprovalCard } from './Approvals';
import Animal from './Animal';
import CardView, { Ask } from './Cards';
import Signups from './control/Signups';
import { useData, useTalk } from './HelenProvider';

const FROM: Partial<Record<Channel, string>> = { telegram: 'por Telegram', alexa: 'por el Echo', siri: 'por Siri', cli: 'desde la terminal', cron: 'aviso' };
/** After this long without talking she starts again from what matters today. */
const FRESH_MS = 3 * 3_600_000;

/** Words with the little format a model writes: paragraphs, lists and bold. Never HTML. */
function Words({ text }: { text: string }) {
  return text.split(/\n{2,}/).map((block, index) => {
    const lines = block.split('\n').filter((line) => line.trim());
    const items = lines.filter((line) => /^\s*(?:[-•*]|\d+\.)\s+/.test(line));
    const bold = (line: string) => line.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
    if (items.length > 1 && items.length === lines.length)
      return (
        <ul key={index}>
          {items.map((line, i) => (
            <li key={i}>{bold(line.replace(/^\s*(?:[-•*]|\d+\.)\s+/, ''))}</li>
          ))}
        </ul>
      );
    return <p key={index}>{bold(lines.join(' '))}</p>;
  });
}

function Said({ text, files }: { text: string; files?: string[] }) {
  const [whole, setWhole] = useState(false);
  const long = text.length > 180;
  return (
    <div className="said">
      <span className="sr">Tú: </span>
      {files?.map((name) => (
        <span key={name} className="said__file">
          <Paperclip aria-hidden="true" /> {name}
        </span>
      ))}
      <p data-short={(long && !whole) || undefined}>{text}</p>
      {long && (
        <button type="button" className="link" onClick={() => setWhole(!whole)}>
          {whole ? 'Ver menos' : 'Ver entero'}
        </button>
      )}
    </div>
  );
}

/** What he said and what she answered: the one being written and the ones before look the same. */
interface Exchange {
  id: string;
  at: string;
  channel: Channel;
  said?: string;
  files?: string[];
  text: string;
  status?: string;
  cards: Card[];
  /** Her turn, once it is kept. */
  answer?: string;
  /** The specialist that answers. */
  who?: Turn['who'];
}

function exchanges(turns: Turn[]): Exchange[] {
  const list: Exchange[] = [];
  for (const turn of turns) {
    const open = list.at(-1);
    if (turn.role === 'user') list.push({ id: turn.id, at: turn.at, channel: turn.channel, said: turn.text, files: turn.files, text: '', cards: [] });
    else if (open && !open.text && open.said !== undefined) Object.assign(open, { answer: turn.id, text: turn.text, cards: turn.cards ?? [], who: turn.who });
    else list.push({ id: turn.id, answer: turn.id, at: turn.at, channel: turn.channel, text: turn.text, cards: turn.cards ?? [], who: turn.who });
  }
  return list;
}

/** Who answers, when it is not her: by its name and with its own face. */
function Speaker({ who }: { who: NonNullable<Turn['who']> }) {
  const { state } = useData();
  const name = state?.equipo?.personas.find(({ id }) => id === who)?.name;
  return name ? (
    <p className="turn__who">
      {state?.look?.who !== 'helen' && <Animal who={OF_PERSONA[who]} still />}
      {name}
    </p>
  ) : null;
}

/** A draft he is retouching stays as he has it while the rest of the conversation is updated. */
const cardKey = (card: Card, index: number) => (card.kind === 'draft' ? `${card.draft.id} ${card.draft.status}` : index);

function ExchangeView({ exchange }: { exchange: Exchange }) {
  const { said, files, text, status, cards, channel, at, who } = exchange;
  const from = FROM[channel];
  return (
    <div className="turn">
      {(said || files?.length) && <Said key={said} text={said ?? ''} files={files} />}
      {who ? <Speaker who={who} /> : <span className="sr">Helen: </span>}
      {text ? (
        <div className="words">
          <Words text={text} />
        </div>
      ) : (
        status !== undefined && (
          <p className="words status">
            <i aria-hidden="true" />
            <i aria-hidden="true" />
            <i aria-hidden="true" /> {status || 'Pensando'}
          </p>
        )
      )}
      {cards.map((card, index) => (
        <CardView key={cardKey(card, index)} card={card} />
      ))}
      {at && (
        <p className="turn__at">
          <time dateTime={at}>{clock(at)}</time>
          {from && `, ${from}`}
        </p>
      )}
    </div>
  );
}

/** What has not left the phone yet. He can think better of it. */
function Waits({ waiting, onDrop }: { waiting: Waiting[]; onDrop(id: string): void }) {
  const said = waiting.filter((item) => item.say);
  const ticks = waiting.length - said.length;
  return (
    <ul className="waits" aria-label="Por enviar">
      {said.map(({ id, say }) => (
        <li key={id}>
          <Said text={say!.text || (say!.audio ? 'Nota de voz' : '')} files={say!.files?.map(({ name }) => name)} />
          <button type="button" className="link" onClick={() => onDrop(id)}>
            Quitar
          </button>
        </li>
      ))}
      <li className="empty">{[said.length > 0 && 'Sin enviar', ticks > 0 && `${ticks === 1 ? 'Un cambio' : `${ticks} cambios`} por guardar`].filter(Boolean).join(' y ')}. Sale solo en cuanto haya conexión.</li>
    </ul>
  );
}

export default function Conversation() {
  const { session, state } = useData();
  const { live, waiting, unsend, ask, problem, phase, hearing, open, send } = useTalk();
  const now = useNow();
  const scroller = useRef<HTMLDivElement>(null);
  const present = useRef<HTMLElement>(null);

  const turns = useMemo(() => state?.turns ?? [], [state]);
  const lastAt = turns.at(-1)?.at;
  const talking = live !== null || (lastAt !== undefined && now.getTime() - Date.parse(lastAt) < FRESH_MS);
  const greeting = useMemo(() => (state && !talking ? greet(state, session?.name ?? '', now) : null), [state, talking, session?.name, now]);
  const listening = phase === 'listening' && !open;
  const past = useMemo(() => exchanges(turns), [turns]);
  // What has not left yet is the last thing he said: what came before it goes up with the rest.
  const current: Exchange | undefined = live ? { id: 'live', at: '', channel: 'web', ...live } : talking && !waiting.length ? past.at(-1) : undefined;
  const history = current && !live ? past.slice(0, -1) : past;
  const approve = state ? toApprove(state, now) : [];
  const [scrolledUp, setScrolledUp] = useState(false);

  /** The last thing said is at the bottom. When it does not fit, it is read from where it starts. */
  const home = (box: HTMLElement) => Math.min(box.scrollHeight - box.clientHeight, (present.current?.offsetTop ?? 0) - parseFloat(getComputedStyle(box).paddingTop));
  const down = () => {
    const box = scroller.current;
    if (box) box.scrollTop = home(box);
  };
  useEffect(() => {
    if (!scrolledUp) down();
  }, [turns.length, live, waiting.length, ask, problem, greeting, listening, approve.length, scrolledUp]);

  return (
    <div className="talk__frame">
      <div ref={scroller} className="talk" onScroll={(event) => setScrolledUp(home(event.currentTarget) - event.currentTarget.scrollTop > 60)}>
        {history.length > 0 && (
          <ol className="log">
            {history.map((exchange, index) => {
              const before = history[index - 1];
              const newDay = !before || daysFrom(before.at, new Date(exchange.at)) !== 0;
              return (
                <li key={exchange.id}>
                  {newDay && <p className="log__day">{dayName(exchange.at, now)}</p>}
                  <ExchangeView exchange={exchange} />
                </li>
              );
            })}
          </ol>
        )}

        <section ref={present} className="now" aria-live={listening ? 'off' : 'polite'} aria-busy={live !== null} aria-label="Ahora">
          {listening ? (
            <p className="hearing">{hearing || 'Te escucho. Habla como te salga.'}</p>
          ) : (
            <>
              {waiting.length > 0 && !live && <Waits waiting={waiting} onDrop={unsend} />}
              {greeting && (
                <div className="turn">
                  <h1 className="words">
                    {greeting.hello} {greeting.text}
                  </h1>
                  {greeting.cards.map((card, index) => (
                    <CardView key={index} card={card} />
                  ))}
                </div>
              )}
              {current && <ExchangeView exchange={current} />}
              {!state && !live && (
                <div className="words words--wait" aria-hidden="true">
                  <span />
                  <span />
                </div>
              )}
              {ask && !live && <Ask ask={ask} said={current?.text} />}
              {approve[0] && !live && <ApprovalCard key={approve[0].id} approval={approve[0]} />}
              {/* Always in the same place: what he is writing in one of its cards must outlive the greeting. */}
              <Signups home />
              {problem && (
                <div className="problem" role="alert">
                  <p>{problem.message}</p>
                  {problem.retry && (
                    <button type="button" className="button" onClick={() => void send(problem.retry!)}>
                      Reintentar
                    </button>
                  )}
                </div>
              )}
              {open && !live && phase !== 'thinking' && <p className="empty">Te oigo. Puedes cortarla cuando quieras.</p>}
              {phase === 'idle' && !live && !ask && !problem && state && (
                <div className="chips chips--scroll" role="group" aria-label="Ideas">
                  {state.recap && (
                    <Link className="chip chip--new" href={`/repaso/${state.recap.id}`}>
                      <Sparkles aria-hidden="true" /> {state.recap.title} ya está listo
                    </Link>
                  )}
                  {suggestions(state, now).slice(0, state.recap ? 2 : 3).map((text) => (
                    <button key={text} type="button" className="chip" onClick={() => void send({ text })}>
                      {text}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      </div>
      {scrolledUp && (
        <button type="button" className="talk__down" aria-label="Ir a lo último" onClick={down}>
          <ChevronDown aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
