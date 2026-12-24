'use client';

import { useState, type FormEvent } from 'react';

import { Plus, Trash } from 'lucide-react';
import { toast } from 'sonner';

import type { LogBook, LogField, LogGoal } from '@/lib/contract';
import { adds, isNumber, valueOf } from '@/lib/logs';

import Over from '../finanzas/Over';
import { useData } from '../HelenProvider';

const TYPES: Array<[LogField['type'], string]> = [
  ['numero', 'Un número'],
  ['euros', 'Dinero'],
  ['minutos', 'Tiempo'],
  ['texto', 'Texto'],
  ['si_no', 'Sí o no'],
];
const EACH: Array<[LogGoal['per'], string]> = [
  ['day', 'al día'],
  ['week', 'a la semana'],
  ['month', 'al mes'],
];
const MAX = 12;

/** One that begins: a name to write and a column to name. */
const BLANK: LogBook = { id: '', name: '', fields: [{ key: 'c1', name: '', type: 'numero' }], entries: [] };

/** Its name, its columns, its goal, and tearing it up. Without a notebook, a new one. */
export default function BookForm({ book: old, onClose, onDeleted }: { book?: LogBook; onClose(): void; onDeleted?(): void }) {
  const book = old ?? BLANK;
  const { act } = useData();
  const [fields, setFields] = useState(book.fields);
  const [chosen, setChosen] = useState<LogGoal['way'] | ''>(book.goal?.way ?? '');
  const [counted, setCounted] = useState(book.goal?.field ?? '');
  const [sure, setSure] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const summed = fields.filter(adds);
  const goalField = summed.find(({ key }) => key === counted);
  // Without the column it was about, there is no goal.
  const way = counted && !goalField ? '' : chosen;
  // A goal of time is in hours: nobody says 600 minutes.
  const hours = goalField?.type === 'minutos';

  const set = (key: string, change: Partial<LogField>) =>
    setFields((all) =>
      all.map((field) => {
        if (field.key !== key) return field;
        const { unit, sum, ...next } = { ...field, ...change };
        return { ...next, ...(next.type === 'numero' && unit ? { unit } : {}), ...(sum === false && isNumber(next) ? { sum } : {}) };
      }),
    );

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    let goal: LogGoal | undefined;
    if (way) {
      const said = valueOf({ name: '', type: 'numero' }, String(form.get('amount')));
      if (typeof said !== 'number' || !(said > 0)) return setProblem('Pon de cuánto es la meta, por ejemplo 3.');
      goal = { ...(goalField ? { field: goalField.key } : {}), amount: hours ? Math.round(said * 60) : said, per: form.get('per') as LogGoal['per'], way };
    }
    setSaving(true);
    setProblem('');
    const done = await act({ action: 'saveLogBook', book: { ...(old ? { id: old.id } : {}), name: String(form.get('name')).trim(), fields: fields.map((field) => ({ ...field, name: field.name.trim() })), ...(goal ? { goal } : {}) } }, undefined, setProblem);
    setSaving(false);
    if (!done) return;
    onClose();
    toast('Guardado');
  };
  const remove = async () => {
    if (!(await act({ action: 'deleteLogBook', id: book.id }, undefined, setProblem))) return;
    onDeleted?.();
  };

  const count = book.entries.length;
  return (
    <Over title={old ? book.name : 'Cuaderno nuevo'} onClose={onClose}>
      <form className="over__form" onSubmit={(event) => void submit(event)}>
        <div className="over__body">
          <label className="field">
            Nombre
            <input name="name" maxLength={60} autoComplete="off" defaultValue={book.name} required />
          </label>
          <fieldset className="columns">
            <legend>Columnas</legend>
            {fields.map((field) => {
              const known = Boolean(old) && book.fields.some(({ key }) => key === field.key);
              return (
                <div key={field.key} className="columns__one">
                  <label className="field">
                    <span className="sr">Nombre de la columna</span>
                    <input value={field.name} maxLength={40} autoComplete="off" placeholder="Nombre" onChange={(event) => set(field.key, { name: event.target.value })} required />
                  </label>
                  <button type="button" className="icon" aria-label={`Quitar la columna ${field.name}`} onClick={() => setFields((all) => all.filter(({ key }) => key !== field.key))}>
                    <Trash aria-hidden="true" />
                  </button>
                  {!known && (
                    <label className="field">
                      <span className="sr">Qué se apunta</span>
                      <select value={field.type} onChange={(event) => set(field.key, { type: event.target.value as LogField['type'] })}>
                        {TYPES.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {field.type === 'numero' && (
                    <label className="field">
                      <span className="sr">Unidad</span>
                      <input value={field.unit ?? ''} maxLength={12} autoComplete="off" autoCapitalize="none" placeholder="km, l, kg…" onChange={(event) => set(field.key, { unit: event.target.value })} />
                    </label>
                  )}
                  {isNumber(field) && (
                    <label className="switch columns__sum">
                      <small>Se suma</small>
                      <input type="checkbox" role="switch" checked={field.sum !== false} onChange={(event) => set(field.key, { sum: event.target.checked ? undefined : false })} />
                    </label>
                  )}
                </div>
              );
            })}
            {fields.length < MAX && (
              <button type="button" className="chip chip--start" onClick={() => setFields((all) => [...all, { key: `c${Date.now().toString(36)}`, name: '', type: 'numero' }])}>
                <Plus aria-hidden="true" /> Otra columna
              </button>
            )}
          </fieldset>
          <fieldset className="newjob columns">
            <legend>Meta</legend>
            <label className="field">
              <span className="sr">Qué clase de meta</span>
              <select
                value={way}
                onChange={(event) => {
                  setChosen(event.target.value as typeof way);
                  if (!goalField) setCounted('');
                }}
              >
                <option value="">Sin meta</option>
                <option value="al_menos">Al menos</option>
                <option value="como_mucho">Como mucho</option>
              </select>
            </label>
            {way && (
              <>
                <label className="field">
                  <span className="sr">{hours ? 'Cuántas horas' : 'Cuánto'}</span>
                  <input name="amount" inputMode="decimal" autoComplete="off" placeholder={hours ? '10' : '3'} defaultValue={book.goal ? String(hours && book.goal.field === counted ? book.goal.amount / 60 : book.goal.amount).replace('.', ',') : ''} required />
                </label>
                <label className="field">
                  <span className="sr">De qué</span>
                  <select value={goalField?.key ?? ''} onChange={(event) => setCounted(event.target.value)}>
                    <option value="">veces</option>
                    {summed.map((field) => (
                      <option key={field.key} value={field.key}>
                        {field.type === 'minutos' ? `horas (${field.name.toLowerCase()})` : field.name.toLowerCase()}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="sr">Cada cuánto</span>
                  <select name="per" defaultValue={book.goal?.per ?? 'week'}>
                    {EACH.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
          </fieldset>
          {!old ? null : sure ? (
            <div className="note" role="alert">
              <p>
                ¿Borro el cuaderno{count ? ` con ${count === 1 ? 'su único apunte' : `sus ${count} apuntes`}` : ''}?
              </p>
              <div className="chips">
                <button type="button" className="button button--danger" onClick={() => void remove()}>
                  Sí, bórralo
                </button>
                <button type="button" className="button" onClick={() => setSure(false)}>
                  No, déjalo
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="link link--start" onClick={() => setSure(true)}>
              Borrar el cuaderno
            </button>
          )}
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
        </div>
      </form>
    </Over>
  );
}
