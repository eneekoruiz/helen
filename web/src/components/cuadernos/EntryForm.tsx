'use client';

import { useId, useState, type FormEvent } from 'react';

import { toast } from 'sonner';

import type { LogBook, LogEntry, LogField } from '@/lib/contract';
import { dayKey } from '@/lib/dates';
import { duration, tellEntry, valueOf } from '@/lib/logs';

import Over from '../finanzas/Over';
import { useData } from '../HelenProvider';

type Value = LogEntry['values'][string];
/** A value to put in its field: "38,5", "1 h 30 min". */
const written = ({ type }: LogField, value: Value | undefined): string => (value === undefined ? '' : typeof value === 'number' ? (type === 'minutos' ? duration(value) : value.toLocaleString('es-ES', { maximumFractionDigits: 3, useGrouping: false })) : String(value));
const HINT: Record<LogField['type'], string> = { numero: '0', euros: '0,00', minutos: '1 h 30 min', texto: '', si_no: '' };

/** Without an entry it notes a new one; with it, it changes that one. */
export default function EntryForm({ book, start, onClose }: { book: Omit<LogBook, 'entries'>; start?: LogEntry; onClose(): void }) {
  const { state, act } = useData();
  const list = useId();
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const before = state?.logs.find(({ id }) => id === book.id)?.entries ?? [];

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    const values: LogEntry['values'] = {};
    for (const field of book.fields) {
      const said = text(`c-${field.key}`);
      if (!said) continue;
      // What he has not touched stays as it was, with all its decimals.
      const old = start?.values[field.key];
      const value = said === written(field, old) ? old! : valueOf(field, said);
      if (value === null) return setProblem(`No entiendo «${said}» en ${field.name}. Escríbelo como ${field.type === 'minutos' ? '1 h 30 min' : '12,5'}.`);
      values[field.key] = value;
    }
    const day = text('day');
    const same = start && day === dayKey(start.at);
    const when = same ? { at: start.at, ...(start.allDay ? { allDay: start.allDay } : {}) } : day === dayKey(new Date()) ? { at: new Date().toISOString() } : { at: new Date(`${day}T12:00`).toISOString(), allDay: true as const };
    setSaving(true);
    setProblem('');
    const done = await act({ action: 'saveEntry', book: book.id, entry: { ...(start ? { id: start.id } : {}), ...when, values, ...(text('note') ? { note: text('note') } : {}) } }, undefined, setProblem);
    setSaving(false);
    if (!done) return;
    onClose();
    toast(start ? 'Cambiado' : 'Apuntado');
  };
  const remove = async () => {
    if (!start || !(await act({ action: 'deleteEntry', book: book.id, id: start.id }, undefined, setProblem))) return;
    onClose();
    toast(`Borrado: ${tellEntry(book, start) || book.name}`, { action: { label: 'Deshacer', onClick: () => void act({ action: 'saveEntry', book: book.id, entry: start }) } });
  };

  return (
    <Over title={start ? 'Cambiar' : `Apuntar en ${book.name}`} onClose={onClose}>
      <form className="over__form" onSubmit={(event) => void save(event)}>
        <div className="over__body">
          {book.fields.map((field) => {
            const label = `${field.name}${field.unit && field.unit !== field.name.toLowerCase() ? ` (${field.unit})` : field.type === 'euros' && !/euro/i.test(field.name) ? ' (€)' : ''}`;
            const old = start?.values[field.key];
            if (field.type === 'si_no')
              return (
                <fieldset key={field.key} className="choice">
                  <legend>{label}</legend>
                  {[['sí', 'Sí', true], ['no', 'No', false], ['', 'Sin decir', undefined]].map(([value, name, is]) => (
                    <label key={String(name)}>
                      <input type="radio" name={`c-${field.key}`} value={String(value)} defaultChecked={old === is} />
                      {name}
                    </label>
                  ))}
                </fieldset>
              );
            const used = field.type === 'texto' ? [...new Set(before.flatMap(({ values }) => values[field.key] ?? []))].slice(-60) : [];
            return (
              <label key={field.key} className="field">
                {label}
                <input name={`c-${field.key}`} inputMode={field.type === 'numero' || field.type === 'euros' ? 'decimal' : undefined} placeholder={HINT[field.type]} autoComplete="off" maxLength={120} defaultValue={written(field, old)} list={used.length ? `${list}-${field.key}` : undefined} />
                {used.length > 0 && (
                  <datalist id={`${list}-${field.key}`}>
                    {used.map((value) => (
                      <option key={String(value)} value={String(value)} />
                    ))}
                  </datalist>
                )}
              </label>
            );
          })}
          <label className="field">
            Día
            <input name="day" type="date" max={dayKey(new Date())} defaultValue={dayKey(start?.at ?? new Date())} required />
          </label>
          <label className="field">
            Nota
            <input name="note" maxLength={200} autoComplete="off" defaultValue={start?.note} />
          </label>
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
          {start && (
            <button type="button" className="button button--danger" onClick={() => void remove()}>
              Borrar
            </button>
          )}
        </div>
      </form>
    </Over>
  );
}
