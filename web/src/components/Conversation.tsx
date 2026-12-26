'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import Link from 'next/link';

import { Paperclip, Sparkles } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { Waiting } from '@/lib/client/shelf';
import type { Card, Channel, Turn } from '@/lib/contract';
import { ago, dayName, daysFrom } from '@/lib/dates';
import { greet, suggestions } from '@/lib/greeting';

import CardView, { Ask } from './Cards';
import { useData, useTalk } from './HelenProvider';

const FROM: Partial<Record<Channel, string>> = { telegram: 'por Telegram', alexa: 'por el Echo', whatsapp: 'por WhatsApp', siri: 'por Siri', cli: 'desde la terminal', cron: 'aviso' };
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
}

function exchanges(turns: Turn[]): Exchange[] {
  const list: Exchange[] = [];
  for (const turn of turns) {
    const open = list.at(-1);
    if (turn.role === 'user') list.push({ id: turn.id, at: turn.at, channel: turn.channel, said: turn.text, files: turn.files, text: '', cards: [] });
    else if (open && !open.text && open.said !== undefined) Object.assign(open, { answer: turn.id, text: turn.text, cards: turn.cards ?? [] });
    else list.push({ id: turn.id, answer: turn.id, at: turn.at, channel: turn.channel, text: turn.text, cards: turn.cards ?? [] });
  }
  return list;
}

/** A draft he is retouching stays as he has it while the rest of the conversation is updated. */
const cardKey = (card: Card, index: number) => (card.kind === 'draft' ? `${card.draft.id} ${card.draft.status}` : index);

/** A quiet way to say that she got it wrong, with a line about what he wanted. */
function Failed({ turn }: { turn: string }) {
  const { act } = useData();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [done, setDone] = useState(false);
  if (done) return <p className="failed__done" role="status">Apuntado en Fallos.</p>;
  if (!open)
    return (
      <button type="button" className="link failed" onClick={() => setOpen(true)}>
        Ha fallado
      </button>
    );
  return (
    <form
      className="failed__form"
      onSubmit={(event) => {
        event.preventDefault();
        void act({ action: 'failure', do: 'apuntar', turn, note }).then((ok) => setDone(Boolean(ok)));
      }}
    >
      <input autoFocus aria-label="Qué querías (puedes dejarlo vacío)" placeholder="Qué querías (si quieres)" value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} />
      <button type="submit" className="chip">
        Guardar
      </button>
    </form>
  );
}

/** «¿Por qué me dices esto?» on every answer (point 66): what she understood and what she based it on. */
function Why({ turn }: { turn: string }) {
  const { act } = useData();
  const [why, setWhy] = useState('');
  if (why)
    return (
      <p className="failed__done" role="status">
        {why}
      </p>
    );
  return (
    <button type="button" className="link failed" onClick={() => void act({ action: 'why', turn }).then((done) => setWhy(done?.why ?? 'No tengo la traza de esa respuesta.'))}>
      ¿Por qué me dices esto?
    </button>
  );
}

function ExchangeView({ exchange, now }: { exchange: Exchange; now: Date }) {
  const { said, files, text, status, cards, channel, at, answer } = exchange;
  const from = FROM[channel];
  return (
    <div className="turn">
      {(said || files?.length) && <Said key={said} text={said ?? ''} files={files} />}
      {from && (
        <p className="turn__from">
          {from}, {ago(at, now)}
        </p>
      )}
      <span className="sr">Helen: </span>
      {text ? (
        <div className="words">
          <Words text={text} />
        </div>
      ) : (
        status !== undefined && <p className="words status">{status || 'Pensando'}</p>
      )}
      {cards.map((card, index) => (
        <CardView key={cardKey(card, index)} card={card} />
      ))}
      {answer && text && (
        <>
          <Why turn={answer} /> <Failed turn={answer} />
        </>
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

/** Cards to read or fill in: Helen steps back to leave them room. */
const ROOMY = new Set<Card['kind']>(['draft', 'recipe', 'agents', 'errand', 'diet', 'secret']);

export default function Conversation({ onAway }: { onAway(away: boolean): void }) {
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
  const roomy = !listening && (ask !== null || Boolean(current?.cards.some((card) => ROOMY.has(card.kind))));
  const [scrolledUp, setScrolledUp] = useState(false);
  useEffect(() => onAway(roomy || scrolledUp), [roomy, scrolledUp, onAway]);

  /** Where the present starts, unless there is not that much to scroll. */
  const home = (box: HTMLElement) => Math.min(box.scrollHeight - box.clientHeight, (present.current?.offsetTop ?? 0) - parseFloat(getComputedStyle(box).paddingTop));
  useEffect(() => {
    const box = scroller.current;
    if (box && !scrolledUp) box.scrollTop = home(box);
  }, [turns.length, live, waiting.length, ask, problem, greeting, listening, roomy, scrolledUp]);

  return (
    <div
      ref={scroller}
      className="talk"
      onScroll={(event) => setScrolledUp(home(event.currentTarget) - event.currentTarget.scrollTop > 60)}
    >
      {history.length > 0 && (
        <ol className="log">
          {history.map((exchange, index) => {
            const before = history[index - 1];
            const newDay = !before || daysFrom(before.at, new Date(exchange.at)) !== 0;
            return (
              <li key={exchange.id}>
                {newDay && <p className="log__day">{dayName(exchange.at, now)}</p>}
                <ExchangeView exchange={exchange} now={now} />
              </li>
            );
          })}
        </ol>
      )}

      {/* Always as tall as the page of paper: what is happening now starts at the top, with the past above it. */}
      <section ref={present} className="now" aria-live={listening ? 'off' : 'polite'} aria-busy={live !== null} aria-label="Ahora">
        {listening ? (
          <p className="hearing">{hearing || 'Te escucho. Habla como te salga.'}</p>
        ) : (
          <>
            {waiting.length > 0 && !live && <Waits waiting={waiting} onDrop={unsend} />}
            {greeting && (
              <div className="turn">
                <h1 className="words">{greeting.text}</h1>
                {greeting.cards.map((card, index) => (
                  <CardView key={index} card={card} />
                ))}
              </div>
            )}
            {current && <ExchangeView exchange={current} now={now} />}
            {!state && !live && (
              <div className="words words--wait" aria-hidden="true">
                <span />
                <span />
              </div>
            )}
            {ask && !live && <Ask ask={ask} said={current?.text} />}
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
                {suggestions(state, now).map((text) => (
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
  );
}
