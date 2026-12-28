'use client';

import { useState } from 'react';

import { ArrowLeftRight, Check, HandCoins, MessageCircle, Pencil, Plus, Repeat, ShoppingBasket, Wallet } from 'lucide-react';
import { toast } from 'sonner';

import { useAsk } from '@/hooks/useAsk';
import { useNow } from '@/hooks/useNow';
import type { GiftCards, Money } from '@/lib/contract';
import { dayKey, monthName, monthOf, since } from '@/lib/dates';
import { allowance, allowanceWords } from '@/lib/nudges';
import { buyers, DECK, euros, goalWords, monthly, people, pots, rhythm, sameCard, stock, sumUp, tell, type Person, type Pot } from '@/lib/money';

import { useData } from '../HelenProvider';
import QuickAdd from '../QuickAdd';
import Tally from '../Tally';
import LineForm, { CountForm, settling, type Start } from './LineForm';
import Lines from './Lines';

/** What is open over the page: a line to note, or how much there is. */
type Open = { start: Start } | { count: string | undefined } | null;

/** The cards he sells, as they hang in the shop. A tap sells one. */
function Deck({ money, onSell, onCount }: { money: Money; onSell(card: GiftCards): void; onCount(): void }) {
  const left = stock(money);
  const cards = [...DECK.map((value) => ({ value, brand: undefined as string | undefined })), ...left.filter((card) => !DECK.some((value) => sameCard(card, { value })) && (card.left > 0 || !card.counted))].sort((a, b) => a.value - b.value);
  const known = left.some(({ counted }) => counted);
  return (
    <section>
      <div className="headed">
        <h2>Vender una tarjeta</h2>
        <button type="button" className="link" onClick={onCount}>
          {known ? 'Contarlas' : 'Decir cuántas tengo'}
        </button>
      </div>
      <ul className="deck">
        {cards.map(({ value, brand }) => {
          const card = left.find((other) => sameCard(other, { value, brand }));
          const count = card?.counted ? Math.max(0, card.left) : null;
          return (
            <li key={`${value} ${brand ?? ''}`}>
              <button type="button" className="gift" data-left={count === null ? undefined : Math.min(count, 3)} onClick={() => onSell({ value, count: 1, ...(brand ? { brand } : {}) })}>
                <span className="gift__value">{euros(value)}</span>
                {brand && <span className="gift__brand">{brand}</span>}
              </button>
              {count !== null && <small>{count === 0 ? 'agotada' : count === 1 ? 'queda una' : `quedan ${count}`}</small>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Debt({ person, money, onOpen, onHistory }: { person: Person; money: Money; onOpen(open: Open): void; onHistory(who: string): void }) {
  const { act } = useData();
  const ask = useAsk();
  const now = useNow();
  const { who, cents } = person;
  const mine = cents > 0;
  const lines = money.movements.filter((m) => m.who === who).sort((a, b) => b.at.localeCompare(a.at));
  const settle = async () => {
    const id = crypto.randomUUID();
    if (await act({ action: 'saveMovements', movements: [{ ...settling(who, cents), total: Math.abs(cents), id, at: new Date().toISOString() }] }))
      toast(mine ? `${who} te ha pagado ${euros(cents)}` : `Has pagado ${euros(-cents)} a ${who}`, { action: { label: 'Deshacer', onClick: () => void act({ action: 'deleteMovements', ids: [id] }) } });
  };
  return (
    <li>
      <details className="debt">
        <summary>
          <span className="plain__two">
            {who}
            <small>{since(person.since, now)}</small>
          </span>
          <strong>{euros(Math.abs(cents))}</strong>
        </summary>
        <div className="debt__more">
          <div className="chips">
            <button type="button" className="chip" onClick={() => void settle()}>
              <Check aria-hidden="true" /> {mine ? 'Me lo ha pagado' : 'Se lo he pagado'}
            </button>
            <button type="button" className="chip" onClick={() => onOpen({ start: { kind: mine ? 'cobro' : 'pago', who } })}>
              Solo una parte
            </button>
            {mine && (
              <button type="button" className="chip" onClick={() => ask(`Escríbele un WhatsApp a ${who} pidiéndole los ${euros(cents)} que me debe y dile de qué son`)}>
                <MessageCircle aria-hidden="true" /> Pedírselo
              </button>
            )}
          </div>
          <Lines movements={lines.slice(0, 4)} label={`Últimos movimientos con ${who}`} />
          {lines.length > 4 && (
            <button type="button" className="link link--start" onClick={() => onHistory(who)}>
              Todo con {who}
            </button>
          )}
        </div>
      </details>
    </li>
  );
}

/** An account: how much there is, and how far what he wants to have there is. */
function Place({ pot: { name, cents, counted }, money, onCount }: { pot: Pot; money: Money; onCount(name: string): void }) {
  const goal = money.goals.find((item) => item.name === name);
  const words = goal && goalWords(goal, { name, cents, counted }, dayKey());
  return (
    <li>
      <span className="plain__two">
        {name}
        {goal && words ? (
          <>
            <span className="savings" aria-hidden="true">
              <span style={{ width: `${Math.min(100, Math.max(0, (cents / goal.total) * 100))}%` }} />
            </span>
            <small>{words.charAt(0).toUpperCase() + words.slice(1)}</small>
          </>
        ) : (
          !counted && cents !== 0 && <small>{cents < 0 ? 'es lo que has sacado de ahí' : 'es lo que ha entrado'}</small>
        )}
      </span>
      <span>{!counted && cents === 0 ? '' : euros(Math.abs(cents))}</span>
      <button type="button" className="icon" aria-label={`Decir cuánto hay en ${name}, o a cuánto quieres llegar`} onClick={() => onCount(name)}>
        <Pencil aria-hidden="true" />
      </button>
    </li>
  );
}

/** What is noted by itself: subscriptions, the rent, his pay. */
function Fixed({ money, onOpen }: { money: Money; onOpen(open: Open): void }) {
  const out = Math.round(money.fixed.reduce((sum, item) => sum - Math.min(0, monthly(item)), 0));
  return (
    <section>
      <div className="headed">
        <h2>Se repite</h2>
        {out > 0 && <p>{euros(out)} al mes</p>}
      </div>
      {money.fixed.length > 0 && (
        <ul className="plain">
          {money.fixed.map((item) => (
            <li key={item.id}>
              <button type="button" className="plain__two plain__open" onClick={() => onOpen({ start: item })}>
                {tell({ ...item, at: '' }).title}
                <small>{rhythm(item)}</small>
              </button>
              <span>{euros(item.total)}</span>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="button" onClick={() => onOpen({ start: { kind: 'gasto', every: 'month' } })}>
        <Repeat aria-hidden="true" /> Añadir algo fijo
      </button>
    </section>
  );
}

function Months({ money, now }: { money: Money; now: Date }) {
  const today = monthOf(now);
  const rows = Array.from({ length: 6 }, (_, i) => today - i)
    .map((month) => ({ month, ...sumUp(money.movements.filter((m) => monthOf(m.at) === month), money) }))
    .filter(({ sold, spent }) => sold || spent);
  if (rows.length === 0) return null;
  const most = Math.max(...rows.map(({ sold }) => sold), 1);
  const blind = rows.reduce((sum, row) => sum + row.blind, 0);
  return (
    <section>
      <h2>Mes a mes</h2>
      <table className="months">
        <thead>
          <tr>
            <th scope="col">Mes</th>
            <th scope="col">Vendido</th>
            <th scope="col">Ganado</th>
            <th scope="col">Gastado</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ month, sold, earned, spent }) => (
            <tr key={month}>
              <th scope="row">{monthName(month % 12)}</th>
              <td>
                {euros(sold)}
                <span className="months__bar" style={{ width: `${(sold / most) * 100}%` }} aria-hidden="true" />
              </td>
              <td>{euros(earned)}</td>
              <td>{euros(spent)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {blind > 0 && <p className="empty">En lo ganado no {blind === 1 ? 'cuento una venta: no sé lo que te costó' : `cuento ${blind} ventas: no sé lo que te costaron`}. Dímelo o ponlo en Precios.</p>}
    </section>
  );
}

export default function Overview({ money, onHistory, onSetup }: { money: Money; onHistory(who: string): void; onSetup(): void }) {
  const now = useNow();
  const [open, setOpen] = useState<Open>(null);
  const all = people(money.movements);
  const mine = all.filter(({ cents }) => cents > 0);
  const theirs = all.filter(({ cents }) => cents < 0);
  const total = (list: Person[]) => euros(Math.abs(list.reduce((sum, { cents }) => sum + cents, 0)));
  const where = pots(money);
  const left = allowance(money, dayKey(now), dayKey);
  const best = buyers(money.movements);
  const start = (kind: Start['kind']) => setOpen({ start: { kind } });

  return (
    <>
      <section>
        <Tally
          text={`${!mine.length && !theirs.length ? (money.movements.length ? 'Nadie te debe nada, y tú tampoco.' : 'Aquí llevo tus cuentas.') : mine.length ? `Te deben ${total(mine)}` : 'Nadie te debe nada'}${theirs.length ? ` y debes ${total(theirs)}.` : mine.length ? '.' : ''}`}
        />
        {left && <p className="empty">{allowanceWords(left)}</p>}
        <QuickAdd label="Apuntar en las cuentas" placeholder="Javi se lleva dos de 20 y me debe 10" say={(text) => `Apunta en mis cuentas: ${text}`} />
        <div className="tiles">
          <button type="button" className="tile" onClick={() => start('cobro')}>
            <HandCoins aria-hidden="true" /> Me han pagado
          </button>
          <button type="button" className="tile" onClick={() => start('compra')}>
            <ShoppingBasket aria-hidden="true" /> He comprado
          </button>
          <button type="button" className="tile" onClick={() => start('gasto')}>
            <Wallet aria-hidden="true" /> He gastado
          </button>
          <button type="button" className="tile" onClick={() => start('me_deben')}>
            <Plus aria-hidden="true" /> Otra cosa
          </button>
        </div>
      </section>
      <Deck money={money} onSell={(card) => setOpen({ start: { kind: 'venta', cards: [card] } })} onCount={() => setOpen({ count: undefined })} />
      {[
        { title: 'Te deben', list: mine },
        { title: 'Debes', list: theirs },
      ].map(({ title, list }) =>
        list.length ? (
          <section key={title}>
            <h2>{title}</h2>
            <ul className="debts">
              {list.map((person) => (
                <Debt key={person.who} person={person} money={money} onOpen={setOpen} onHistory={onHistory} />
              ))}
            </ul>
          </section>
        ) : null,
      )}
      {money.movements.length > 0 && (
        <section>
          <h2>Dónde está tu dinero</h2>
          <ul className="plain">
            {where.map((pot) => (
              <Place key={pot.name} pot={pot} money={money} onCount={(name) => setOpen({ count: name })} />
            ))}
          </ul>
          <button type="button" className="button" onClick={() => start('traspaso')}>
            <ArrowLeftRight aria-hidden="true" /> Mover dinero
          </button>
        </section>
      )}
      {money.movements.length > 0 && <Fixed money={money} onOpen={setOpen} />}
      <Months money={money} now={now} />
      {best.length > 2 && (
        <section>
          <h2>Quién te compra más</h2>
          <ol className="plain">
            {best.slice(0, 5).map(({ who, cents }) => (
              <li key={who}>
                <span>{who}</span>
                <span>{euros(cents)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {money.movements.length === 0 && (
        <p className="empty">
          Cuéntame cómo estás ahora y sigo desde ahí: «Javi me debe 20, Ane 15, y yo le debo 60 al proveedor». ¿Las llevabas en Excel?{' '}
          <button type="button" className="link" onClick={onSetup}>
            Tráetelas
          </button>
        </p>
      )}
      {open && 'start' in open && <LineForm start={open.start} onClose={() => setOpen(null)} />}
      {open && 'count' in open && <CountForm account={open.count} onClose={() => setOpen(null)} />}
    </>
  );
}
