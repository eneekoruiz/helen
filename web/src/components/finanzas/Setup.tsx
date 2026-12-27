'use client';

import { useState, type FormEvent } from 'react';

import { Upload, X } from 'lucide-react';
import { toast } from 'sonner';

import { readTable, understand, type Reading } from '@/lib/client/ledger';
import type { Money, MovementKind } from '@/lib/contract';
import { dayMonth } from '@/lib/dates';
import { centsOf, costs, euros, people, pots, priceOf, sameCard, written } from '@/lib/money';

import { useData } from '../HelenProvider';
import { kindsOf } from './LineForm';

const MEANS: Array<[MovementKind, string]> = [
  ['venta', 'Una venta'],
  ['compra', 'Una compra para vender'],
  ['me_deben', 'Me deben ese dinero'],
  ['debo', 'Debo ese dinero'],
  ['cobro', 'Me pagan una deuda'],
  ['pago', 'Pago una deuda'],
  ['presto', 'Dejo dinero'],
  ['me_prestan', 'Me dejan dinero'],
  ['gasto', 'Un gasto'],
  ['ingreso', 'Un ingreso'],
  ['ajuste', 'Un cambio en una cuenta'],
];
const amount = (list: Array<{ cents: number }>) => euros(Math.abs(list.reduce((sum, { cents }) => sum + cents, 0)));

/** His accounts from before, from the file to here, after seeing what comes out of them. */
function Import() {
  const { act } = useData();
  const [table, setTable] = useState<Awaited<ReturnType<typeof readTable>> | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [meaning, setMeaning] = useState<Record<string, MovementKind>>({});
  const [problem, setProblem] = useState('');
  const read = async (from: typeof table, means: typeof meaning) => {
    setProblem('');
    try {
      setReading(from && (await understand(from, means)));
    } catch (error) {
      setReading(null);
      setProblem(error instanceof Error ? error.message : 'No he podido leer ese archivo.');
    }
  };
  const open = async (file: File | undefined) => {
    if (!file) return;
    setMeaning({});
    try {
      const next = await readTable(file);
      setTable(next);
      await read(next, {});
    } catch (error) {
      setReading(null);
      setProblem(error instanceof Error ? error.message : 'No he podido leer ese archivo.');
    }
  };
  const mean = (operation: string, kind: MovementKind) => {
    const next = { ...meaning, [operation]: kind };
    setMeaning(next);
    void read(table, next);
  };
  const bring = async () => {
    const movements = reading!.movements;
    if (!(await act({ action: 'saveMovements', movements }, undefined, setProblem))) return;
    setReading(null);
    toast(`Traídos ${movements.length} movimientos`, { action: { label: 'Deshacer', onClick: () => void act({ action: 'deleteMovements', ids: movements.map(({ id }) => id) }) } });
  };

  const lines = reading ? [...reading.movements].sort((a, b) => a.at.localeCompare(b.at)) : [];
  const all = people(lines);
  return (
    <section>
      <h2>Traer las de Excel</h2>
      <p className="empty">Vale tu libro con la hoja MOVIMIENTOS, o cualquier Excel o CSV con fecha, tipo de operación e importe. Antes de guardar nada te enseño lo que he entendido.</p>
      <label className="button file">
        <Upload aria-hidden="true" /> Elegir archivo
        <input type="file" accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => void open(event.target.files?.[0])} />
      </label>
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      {reading && (
        <div className="ask" role="group" aria-label="Lo que he entendido">
          <p className="ask__question">
            {lines.length > 1
              ? `${lines.length} movimientos, del ${dayMonth(lines[0]!.at)} al ${dayMonth(lines.at(-1)!.at)}`
              : lines.length
                ? `Un movimiento, del ${dayMonth(lines[0]!.at)}`
                : 'Todavía no he entendido ninguno'}
          </p>
          {lines.length > 0 && (
            <p className="ask__detail">
              Con ellos te deben {amount(all.filter(({ cents }) => cents > 0))} y debes {amount(all.filter(({ cents }) => cents < 0))}.
            </p>
          )}
          {reading.bad.length > 0 && (
            <p className="ask__detail">
              {reading.bad.length === 1
                ? `La fila ${reading.bad[0]} se queda fuera: le falta`
                : `Se quedan fuera las filas ${reading.bad.slice(0, 8).join(', ')}${reading.bad.length > 8 ? '…' : ''}: les falta`}{' '}
              la fecha o el importe.
            </p>
          )}
          {[...reading.unknown, ...Object.keys(meaning).map((name): [string, number] => [name, 0])].map(([operation, count]) => (
            <label key={operation} className="field">
              ¿Qué es «{operation || 'sin nombre'}»?{count ? ` Sale ${count === 1 ? 'una vez' : `${count} veces`}.` : ''}
              <select value={meaning[operation] ?? ''} onChange={(event) => mean(operation, event.target.value as MovementKind)}>
                <option value="" disabled>
                  Elige
                </option>
                {MEANS.map(([kind, label]) => (
                  <option key={kind} value={kind}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <div className="ask__answers">
            <button type="button" className="button button--main" disabled={lines.length === 0} onClick={() => void bring()}>
              Traerlos
            </button>
            <button type="button" className="button" onClick={() => setReading(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export default function Setup({ money }: { money: Money }) {
  const { act } = useData();
  const [problem, setProblem] = useState('');
  const kinds = kindsOf(money);
  const costOf = costs(money);
  const accounts = pots(money).map(({ name }) => name);
  /** Without any movement in it, an account can go. */
  const idle = money.accounts.filter((name) => name !== money.usual && !money.movements.some((m) => m.account === name || m.to === name));
  const { movements: _, ...now } = money;

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    const cents = (name: string): number | undefined => {
      if (!text(name)) return undefined;
      const value = centsOf(text(name));
      if (value === null) throw new Error(`«${text(name)}» no es una cantidad. Escríbela así: 12,50.`);
      return value;
    };
    try {
      const prices = kinds.flatMap((kind, i) => {
        const [cost, price] = [cents(`cost-${i}`), cents(`price-${i}`)];
        // Only what he has changed: the average of what he has paid keeps counting by itself.
        const same = written(cost) === written(costOf(kind));
        const kept = same ? money.prices.find((item) => sameCard(item, kind))?.cost : cost;
        return kept === undefined && (price === undefined || price === kind.value)
          ? []
          : [{ ...kind, ...(kept === undefined ? {} : { cost: kept }), ...(price === undefined || price === kind.value ? {} : { price }) }];
      });
      const more = text('account');
      const cap = cents('cap');
      const supplier = text('supplier') || money.supplier;
      const settings = {
        usual: text('usual'),
        accounts: more ? [...accounts, more] : accounts,
        supplier: money.supplier,
        prices,
        ...(cap ? { cap } : {}),
        ...(form.has('aloud') ? { aloud: true } : {}),
      };
      setProblem('');
      if (!(await act({ action: 'setMoney', settings }, undefined, setProblem))) return;
      if (supplier !== money.supplier && !(await act({ action: 'renamePerson', from: money.supplier, to: supplier }, undefined, setProblem))) return;
      (element.elements.namedItem('account') as HTMLInputElement).value = '';
      toast('Guardado');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'No se ha guardado.');
    }
  };

  return (
    <>
      <form className="auto__form" onSubmit={(event) => void save(event)}>
        <section className="prices">
          <h2>Precios</h2>
          <p className="empty">Con lo que te cuesta cada tarjeta sé lo que ganas. Si apuntas las compras, sale solo.</p>
          <table className="sheet">
            <thead>
              <tr>
                <td />
                <th scope="col">Te cuesta</th>
                <th scope="col">La vendes a</th>
              </tr>
            </thead>
            <tbody>
              {kinds.map((kind, i) => {
                const name = `${euros(kind.value)} ${kind.brand ?? ''}`.trim();
                return (
                  <tr key={name}>
                    <th scope="row">{name}</th>
                    <td>
                      <input name={`cost-${i}`} aria-label={`Lo que te cuesta la de ${name}`} inputMode="decimal" placeholder="No sé" defaultValue={written(costOf(kind))} />
                    </td>
                    <td>
                      <input name={`price-${i}`} aria-label={`A cuánto vendes la de ${name}`} inputMode="decimal" defaultValue={written(priceOf(kind, money.prices))} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
        <label className="field">
          Quién te vende las tarjetas
          <input name="supplier" maxLength={60} defaultValue={money.supplier} />
        </label>
        <label className="field">
          Si no digo dónde va el dinero, es
          <select name="usual" defaultValue={money.usual}>
            {accounts.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label className="field">
          Añadir otra cuenta
          <input name="account" maxLength={40} placeholder="PayPal, hucha del viaje" />
        </label>
        {idle.length > 0 && accounts.length > 1 && (
          <div className="chips">
            {idle.map((name) => (
              <button
                key={name}
                type="button"
                className="chip"
                aria-label={`Quitar la cuenta ${name}`}
                onClick={() => void act({ action: 'setMoney', settings: { ...now, accounts: money.accounts.filter((other) => other !== name) } }, undefined, setProblem)}
              >
                {name} <X aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
        <label className="field">
          Avísame si en un mes gasto más de
          <input name="cap" inputMode="decimal" placeholder="Sin tope" defaultValue={written(money.cap)} />
        </label>
        <label className="switch">
          <span className="auto__name">
            Decir mis cuentas por el Echo
            <small>Apagado, por el altavoz solo apunta. Si preguntas, te lo manda al móvil.</small>
          </span>
          <input type="checkbox" role="switch" name="aloud" defaultChecked={money.aloud} />
        </label>
        {problem && (
          <p className="error" role="alert">
            {problem}
          </p>
        )}
        <button type="submit" className="button button--main">
          Guardar
        </button>
      </form>
      <Import />
    </>
  );
}
