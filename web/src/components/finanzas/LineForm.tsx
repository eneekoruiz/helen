'use client';

import { useId, useState, type FormEvent } from 'react';

import { Minus, Plus } from 'lucide-react';
import { toast } from 'sonner';

import type { Fixed, GiftCards, Money, Movement, MovementKind, Repeats } from '@/lib/contract';
import { dayKey } from '@/lib/dates';
import { CATEGORIES, centsOf, DECK, euros, movesCash, nextCosts, onCredit, people, pots, sameCard, stock, tell, worth, written } from '@/lib/money';

import { useData } from '../HelenProvider';
import Over from './Over';

/** What the form starts with. With an id, it changes that line; with `every`, it is about something that repeats. */
export type Start = Partial<Movement> & Pick<Movement, 'kind'> & Partial<Pick<Fixed, 'every' | 'from' | 'times'>>;

const KINDS: Array<[MovementKind, string]> = [
  ['venta', 'He vendido'],
  ['compra', 'He comprado para vender'],
  ['cobro', 'Me han pagado lo que me debían'],
  ['pago', 'He pagado lo que debía'],
  ['gasto', 'He gastado'],
  ['ingreso', 'He cobrado o ingresado'],
  ['me_deben', 'Me deben dinero'],
  ['debo', 'Debo dinero'],
  ['presto', 'He dejado dinero'],
  ['me_prestan', 'Me han dejado dinero'],
  ['traspaso', 'He movido dinero de sitio'],
];
const WHO: Partial<Record<MovementKind, string>> = { venta: 'A quién', compra: 'A quién', cobro: 'Quién te ha pagado', pago: 'A quién', me_deben: 'Quién', debo: 'A quién', presto: 'A quién', me_prestan: 'Quién' };

const RHYTHMS: Array<[Repeats, string]> = [
  ['month', 'Cada mes'],
  ['week', 'Cada semana'],
  ['year', 'Cada año'],
  ['day', 'Cada día'],
];

/** What the cards come to: at the price he sells them, or at what the last ones cost him. */
function comesTo(kind: MovementKind, cards: GiftCards[], money: Money): number | undefined {
  if (kind === 'venta') return worth(cards, money.prices);
  const costOf = nextCosts(money);
  const units = cards.map((card) => (costOf(card) ?? NaN) * card.count);
  const sum = Math.round(units.reduce((total, unit) => total + unit, 0));
  return Number.isNaN(sum) ? undefined : sum;
}

/** One − and one + for each card. */
function Picker({ kinds, cards, onChange }: { kinds: Array<Omit<GiftCards, 'count'>>; cards: GiftCards[]; onChange(cards: GiftCards[]): void }) {
  const [other, setOther] = useState('');
  const set = (kind: Omit<GiftCards, 'count'>, count: number) => onChange([...cards.filter((card) => !sameCard(card, kind)), ...(count > 0 ? [{ ...kind, count }] : [])].sort((a, b) => a.value - b.value));
  const all = [...kinds, ...cards.filter((card) => !kinds.some((kind) => sameCard(kind, card)))];
  const add = () => {
    const value = centsOf(other);
    if (!value) return;
    set({ value }, (cards.find((card) => sameCard(card, { value }))?.count ?? 0) + 1);
    setOther('');
  };
  return (
    <fieldset className="picker">
      <legend>Tarjetas</legend>
      {all.map((kind) => {
        const count = cards.find((card) => sameCard(card, kind))?.count ?? 0;
        const name = `${euros(kind.value)}${kind.brand ? ` ${kind.brand}` : ''}`;
        return (
          <div key={name} className="picker__card" data-some={count > 0 || undefined}>
            <button type="button" className="icon" aria-label={`Quitar una de ${name}`} disabled={count === 0} onClick={() => set(kind, count - 1)}>
              <Minus aria-hidden="true" />
            </button>
            <output aria-label={`${count} de ${name}`}>
              <b>{count}</b> de {name}
            </output>
            <button type="button" className="icon" aria-label={`Añadir una de ${name}`} onClick={() => set(kind, count + 1)}>
              <Plus aria-hidden="true" />
            </button>
          </div>
        );
      })}
      <div className="picker__card">
        <input aria-label="Añadir otro valor" placeholder="Otra: 50" inputMode="decimal" value={other} onChange={(event) => setOther(event.target.value)} onBlur={add} />
        <button type="button" className="icon" aria-label="Añadir una de ese valor" onClick={add}>
          <Plus aria-hidden="true" />
        </button>
      </div>
    </fieldset>
  );
}

/** The kinds of card he works with: the usual ones and any other he has had. */
export const kindsOf = (money: Money): Array<Omit<GiftCards, 'count'>> =>
  [...DECK.map((value) => ({ value })), ...stock(money), ...money.prices]
    .map(({ value, brand }: Omit<GiftCards, 'count'>) => ({ value, ...(brand ? { brand } : {}) }))
    .filter((kind, i, all) => all.findIndex((other) => sameCard(other, kind)) === i)
    .sort((a, b) => a.value - b.value);

export default function LineForm({ start, onClose }: { start: Start; onClose(): void }) {
  const { state, act } = useData();
  const money = state!.money;
  const names = useId();
  const [kind, setKind] = useState(start.kind);
  const [cards, setCards] = useState(start.cards ?? []);
  const [total, setTotal] = useState(written(start.total ?? (start.cards && comesTo(start.kind, start.cards, money))));
  /** He has written the amount himself: the cards do not change it. */
  const [his, setHis] = useState(start.total !== undefined && (!start.cards || start.total !== worth(start.cards, money.prices)));
  const paid = start.total === undefined || start.paid === undefined ? null : start.paid;
  const [pays, setPays] = useState<'todo' | 'nada' | 'parte'>(paid === null ? 'todo' : paid === 0 ? 'nada' : 'parte');
  const [every, setEvery] = useState<Repeats | ''>(start.every ?? '');
  const [who, setWho] = useState(start.who ?? (start.kind === 'compra' ? money.supplier : ''));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');

  const credit = onCredit({ kind });
  /** Sales and purchases are different every time. */
  const repeats = credit ? '' : every;
  const pick = (next: GiftCards[], as = kind) => {
    setCards(next);
    if (!his) setTotal(written(comesTo(as, next, money)));
  };
  const open = people(money.movements);
  const near = open
    .filter((item) => (kind === 'cobro' ? item.cents > 0 : kind === 'pago' ? item.cents < 0 : kind === 'compra' || item.who !== money.supplier))
    .sort((a, b) => (kind === 'cobro' || kind === 'pago' ? 0 : b.last.localeCompare(a.last)))
    .slice(0, 5);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    const amount = centsOf(total);
    if (!amount) return setProblem('Pon cuánto es, por ejemplo 12,50.');
    const part = pays === 'parte' ? centsOf(text('part')) : null;
    if (credit && pays === 'parte' && part === null) return setProblem('Pon cuánto se ha pagado ya.');
    const day = text('day');
    const same = {
      ...(start.id ? { id: start.id } : {}),
      total: amount,
      ...(WHO[kind] && who.trim() ? { who: who.trim() } : {}),
      ...(form.has('account') ? { account: text('account') } : {}),
      ...(form.has('to') ? { to: text('to') } : {}),
      ...(text('what') ? { what: text('what') } : {}),
      ...(form.has('category') ? { category: text('category') } : {}),
    };
    const line = {
      ...same,
      kind,
      at: day === dayKey(start.at) ? (start.at ?? new Date().toISOString()) : new Date(`${day}T12:00`).toISOString(),
      ...(credit && pays !== 'todo' ? { paid: part ?? 0 } : {}),
      ...(start.cost !== undefined && kind === 'venta' ? { cost: start.cost } : {}),
      ...(credit && cards.length ? { cards } : {}),
    };
    setSaving(true);
    setProblem('');
    const done = await act(repeats ? { action: 'saveFixed', fixed: { ...same, kind: kind as Fixed['kind'], every: repeats, from: day } } : { action: 'saveMovements', movements: [line] }, undefined, setProblem);
    setSaving(false);
    if (!done) return;
    onClose();
    toast(start.id ? 'Cambiado' : 'Apuntado');
  };
  const remove = async () => {
    if (start.every) {
      const old = start as Fixed;
      if (!(await act({ action: 'deleteFixed', id: old.id }, undefined, setProblem))) return;
      onClose();
      return toast('Ya no se repite', { action: { label: 'Deshacer', onClick: () => void act({ action: 'saveFixed', fixed: old }) } });
    }
    const old = start as Movement;
    if (!(await act({ action: 'deleteMovements', ids: [old.id] }, undefined, setProblem))) return;
    onClose();
    toast(`Borrado: ${tell(old).title}`, { action: { label: 'Deshacer', onClick: () => void act({ action: 'saveMovements', movements: [old] }) } });
  };

  const accounts = pots(money).map(({ name }) => name);
  const account = (label: string, name: string, first: string) => (
    <label className="field">
      {label}
      <select name={name} defaultValue={first}>
        {accounts.map((item) => (
          <option key={item}>{item}</option>
        ))}
      </select>
    </label>
  );

  /** An expense is known by what it was; in the rest it is only a note. */
  const named = kind === 'gasto' || kind === 'ingreso';
  const what = (
    <label className="field">
      {named ? 'De qué' : 'Nota'}
      <input name="what" maxLength={120} defaultValue={start.what} />
    </label>
  );

  if (start.kind === 'ajuste')
    return (
      <Over title={tell(start as Movement).title} onClose={onClose}>
        <div className="over__body">
          <p>Con esto cuadraste las cuentas. Si lo borras, vuelven a contar como antes.</p>
          {problem && <p className="error">{problem}</p>}
        </div>
        <div className="over__foot">
          <button type="button" className="button button--danger" onClick={() => void remove()}>
            Borrar
          </button>
        </div>
      </Over>
    );

  return (
    <Over title={start.id ? 'Cambiar' : start.every ? 'Algo que se repite' : 'Apuntar'} onClose={onClose}>
      <form className="over__form" onSubmit={(event) => void save(event)}>
        <div className="over__body">
          <label className="field">
            Qué ha pasado
            <select
              value={kind}
              onChange={(event) => {
                const next = event.target.value as MovementKind;
                setKind(next);
                if (next === 'compra' && !who) setWho(money.supplier);
                if (onCredit({ kind: next })) pick(cards, next);
              }}
            >
              {KINDS.filter(([value]) => !start.every || !onCredit({ kind: value })).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {credit && <Picker kinds={kindsOf(money)} cards={cards} onChange={pick} />}
          {WHO[kind] && (
            <div className="field">
              <label htmlFor={`${names}-who`}>{WHO[kind]}</label>
              <input id={`${names}-who`} list={names} autoComplete="off" autoCapitalize="words" maxLength={60} value={who} onChange={(event) => setWho(event.target.value)} required={!credit || pays !== 'todo'} />
              <datalist id={names}>
                {open.map((item) => (
                  <option key={item.who} value={item.who} />
                ))}
              </datalist>
              {near.length > 0 && (
                <div className="chips">
                  {near.map((item) => (
                    <button
                      key={item.who}
                      type="button"
                      className="chip"
                      aria-pressed={item.who === who}
                      onClick={() => {
                        setWho(item.who);
                        if ((kind === 'cobro' || kind === 'pago') && !his) setTotal(written(Math.abs(item.cents)));
                      }}
                    >
                      {item.who}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <label className="field">
            {credit ? 'En total' : 'Cuánto'}
            <input
              inputMode="decimal"
              placeholder={kind === 'compra' ? 'Lo que te han costado' : '0,00'}
              value={total}
              onChange={(event) => {
                setTotal(event.target.value);
                setHis(event.target.value !== '');
              }}
              required
            />
          </label>
          {named && what}
          {credit && (
            <fieldset className="choice">
              <legend>{kind === 'venta' ? '¿Te ha pagado?' : '¿Lo has pagado?'}</legend>
              {(['todo', 'nada', 'parte'] as const).map((value) => (
                <label key={value}>
                  <input type="radio" name="pays" value={value} checked={pays === value} onChange={() => setPays(value)} />
                  {value === 'todo' ? 'Sí, todo' : value === 'nada' ? (kind === 'venta' ? 'Me lo debe' : 'Lo debo') : 'Una parte'}
                </label>
              ))}
            </fieldset>
          )}
          {credit && pays === 'parte' && (
            <label className="field">
              Cuánto se ha pagado ya
              <input name="part" inputMode="decimal" placeholder="0,00" defaultValue={written(paid ?? undefined)} required />
            </label>
          )}
          {kind === 'gasto' && (
            <label className="field">
              Categoría
              <select name="category" defaultValue={start.category ?? 'otros'}>
                {CATEGORIES.map((item) => (
                  <option key={item} value={item}>
                    {item.charAt(0).toUpperCase() + item.slice(1)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {movesCash(kind) && !(credit && pays === 'nada') && account(kind === 'traspaso' ? 'De dónde' : kind === 'venta' || kind === 'cobro' || kind === 'ingreso' || kind === 'me_prestan' ? 'Dónde ha entrado' : 'De dónde ha salido', 'account', start.account ?? (kind === 'traspaso' ? 'Ahorros' : money.usual))}
          {kind === 'traspaso' && account('A dónde', 'to', start.to ?? money.usual)}
          {!credit && (start.every || !start.id) && (
            <label className="field">
              Se repite
              <select value={every} onChange={(event) => setEvery(event.target.value as typeof every)}>
                {!start.every && <option value="">No, es de una vez</option>}
                {RHYTHMS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            {repeats ? 'Desde el día' : 'Día'}
            <input key={repeats && 'from'} name="day" type="date" max={repeats ? undefined : dayKey()} defaultValue={start.from ?? dayKey(start.at)} required />
          </label>
          {repeats && <p className="empty">Lo apunto yo sola cada vez que toque.</p>}
          {!named && what}
          {problem && (
            <p className="error" role="alert">
              {problem}
            </p>
          )}
        </div>
        <div className="over__foot">
          <button type="submit" className="button button--main" disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
          {start.id && (
            <button type="button" className="button button--danger" onClick={() => void remove()}>
              Borrar
            </button>
          )}
        </div>
      </form>
    </Over>
  );
}

/** How much there is now in an account and what he wants to get to, or how many cards he has left. The difference is noted for him. */
export function CountForm({ account, onClose }: { account?: string; onClose(): void }) {
  const { state, act } = useData();
  const money = state!.money;
  const [problem, setProblem] = useState('');
  const kinds = kindsOf(money);
  const now = stock(money);
  const left = (kind: Omit<GiftCards, 'count'>) => now.find((card) => sameCard(card, kind))?.left ?? 0;
  const pot = pots(money).find(({ name }) => name === account);
  const goal = money.goals.find(({ name }) => name === account);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const base = { kind: 'ajuste' as const, at: new Date().toISOString() };
    let line: Omit<Movement, 'id'> | undefined;
    if (account) {
      const text = (name: string) => String(form.get(name) ?? '').trim();
      const [there, total] = [centsOf(text('there')), centsOf(text('goal'))];
      if ((text('there') && there === null) || (text('goal') && total === null)) return setProblem('Pon solo la cantidad, por ejemplo 120.');
      if (there === null && !total && !goal) return setProblem('Pon cuánto hay, por ejemplo 120.');
      if (there !== null && (there !== pot?.cents || !pot.counted)) line = { ...base, account, total: there - (pot?.cents ?? 0) };
      const by = text('by');
      if ((total ?? 0) !== (goal?.total ?? 0) || (total && by !== (goal?.by ?? '')))
        if (!(await act({ action: 'setGoal', goal: { name: account, total: total ?? 0, ...(total && by ? { by } : {}) } }, undefined, setProblem))) return;
    } else {
      const cards = kinds.map((kind, i) => ({ ...kind, count: Number(form.get(String(i))) - left(kind) })).filter(({ count }) => count !== 0);
      if (!cards.length) return onClose();
      line = { ...base, total: 0, cards };
    }
    if (line && !(await act({ action: 'saveMovements', movements: [line] }, undefined, setProblem))) return;
    onClose();
    toast('Al día');
  };

  return (
    <Over title={account ? `¿Cuánto hay en ${account}?` : '¿Cuántas te quedan?'} onClose={onClose}>
      <form className="over__form" onSubmit={(event) => void save(event)}>
        <div className="over__body">
          {account ? (
            <>
              <label className="field">
                Ahora mismo hay
                <input name="there" inputMode="decimal" placeholder="0,00" defaultValue={pot?.counted ? written(pot.cents) || '0' : ''} />
              </label>
              <label className="field">
                Quiero llegar a
                <input name="goal" inputMode="decimal" placeholder="Sin meta" defaultValue={written(goal?.total)} />
              </label>
              <label className="field">
                Para cuándo, si hay fecha
                <input name="by" type="date" min={dayKey()} defaultValue={goal?.by} />
              </label>
            </>
          ) : (
            <div className="counts">
              {kinds.map((kind, i) => (
                <label key={`${kind.value} ${kind.brand ?? ''}`} className="field">
                  De {euros(kind.value)} {kind.brand}
                  <input name={String(i)} type="number" inputMode="numeric" min={0} max={999} defaultValue={Math.max(0, left(kind))} required />
                </label>
              ))}
            </div>
          )}
          {problem && (
            <p className="error" role="alert">
              {problem}
            </p>
          )}
        </div>
        <div className="over__foot">
          <button type="submit" className="button button--main">
            Guardar
          </button>
        </div>
      </form>
    </Over>
  );
}

/** What someone owes, or is owed, in one tap. */
export const settling = (who: string, cents: number): Start => ({ kind: cents > 0 ? 'cobro' : 'pago', who, total: Math.abs(cents) });
