'use client';

import { useState, type FormEvent, type ReactNode } from 'react';

import { Trash } from 'lucide-react';
import { toast } from 'sonner';

import Over from '../finanzas/Over';

interface Base {
  name: string;
  label: string;
  required?: boolean;
}
export type Field =
  | (Base & { kind?: 'text' | 'tel' | 'email' | 'url' | 'date' | 'time' | 'datetime-local' | 'number' | 'area'; value?: string | number; placeholder?: string; max?: number; min?: number })
  | (Base & { kind: 'select'; value?: string; options: ReadonlyArray<readonly [value: string, label: string]> })
  | (Base & { kind: 'switch'; value?: boolean });

/** What is written in the form. A switch is "on" or "". */
export type Values = Record<string, string>;
type Tell = (problem: string) => void;

function Input({ field }: { field: Field }) {
  const { name, label, required } = field;
  if (field.kind === 'switch')
    return (
      <label className="switch">
        {label}
        <input name={name} type="checkbox" role="switch" defaultChecked={field.value} />
      </label>
    );
  return (
    <label className="field">
      {label}
      {field.kind === 'select' ? (
        <select name={name} defaultValue={field.value}>
          {field.options.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      ) : field.kind === 'area' ? (
        <textarea name={name} rows={2} defaultValue={field.value} placeholder={field.placeholder} maxLength={field.max} required={required} />
      ) : (
        <input name={name} type={field.kind ?? 'text'} defaultValue={field.value} placeholder={field.placeholder} required={required} autoComplete="off" {...(field.kind === 'number' ? { inputMode: 'decimal', step: 'any', min: field.min, max: field.max } : { maxLength: field.max })} {...(field.kind === 'url' || field.kind === 'email' ? { autoCapitalize: 'none' } : {})} />
      )}
    </label>
  );
}

/** A form over the page for one thing of his. `save` and `remove` answer null when it could not be, and say why with `tell`. */
export default function EditSheet({ title, fields, save, remove, onClose, said = 'Guardado', children }: {
  title: string;
  fields: Field[];
  save(values: Values, tell: Tell): Promise<unknown>;
  /** `sure`: what to ask before, when there is no way back. */
  remove?: { label: string; sure?: string; run(tell: Tell): Promise<unknown> };
  onClose(): void;
  said?: string;
  /** What goes under the fields and is not saved with them. */
  children?: ReactNode;
}) {
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const does = async (job: (tell: Tell) => Promise<unknown>, after?: string) => {
    setBusy(true);
    setProblem('');
    const done = await job(setProblem);
    setBusy(false);
    if (done === null) return;
    onClose();
    if (after) toast(after);
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries(fields.map(({ name }) => [name, String(form.get(name) ?? '').trim()]));
    void does((tell) => save(values, tell), said);
  };
  return (
    <Over title={title} onClose={onClose}>
      <form className="over__form" onSubmit={submit}>
        <div className="over__body">
          {fields.map((field) => (
            <Input key={field.name} field={field} />
          ))}
          {children}
          {problem && (
            <p className="error" role="alert">
              {problem}
            </p>
          )}
          {sure && <p role="alert">{remove?.sure}</p>}
        </div>
        <div className="over__foot">
          {remove && (
            <button type="button" className="button button--danger" disabled={busy} onClick={() => (remove.sure && !sure ? setSure(true) : void does(remove.run))}>
              <Trash aria-hidden="true" /> {sure ? 'Sí, borrar' : remove.label}
            </button>
          )}
          <button type="submit" className="button button--main" disabled={busy}>
            {busy ? 'Un momento…' : 'Guardar'}
          </button>
        </div>
      </form>
    </Over>
  );
}
