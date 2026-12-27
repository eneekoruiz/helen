'use client';

import { useState, type FormEvent } from 'react';

import { Plus, Trash } from 'lucide-react';
import { toast } from 'sonner';

import type { GradePart, HelenState, MailExam, Subject, Uni } from '@/lib/contract';
import { average, num, verdict } from '@/lib/grades';

import { useData } from '../HelenProvider';
import Tally from '../Tally';
import Topic, { Topics } from '../Topic';
import Profesora from './Profesora';

const NONE: Uni = { max: 10, pass: 5, subjects: [], exams: [], domains: [], classAsk: true };
const TYPES: Record<MailExam['type'], string> = { examen: 'Examen', entrega: 'Entrega', revision: 'Revisión' };

type Row = Record<'name' | 'weight' | 'min' | 'score', string>;
const EMPTY: Row = { name: '', weight: '', min: '', score: '' };
const COLUMNS: Array<[Exclude<keyof Row, 'name'>, string]> = [
  ['weight', 'Peso %'],
  ['min', 'Mínimo'],
  ['score', 'Nota'],
];
const row = ({ name, weight, min, score }: GradePart): Row => ({ name, weight: num(weight), min: min === undefined ? '' : num(min), score: score === undefined ? '' : num(score) });
const value = (text: string): number => Number(text.trim().replace(',', '.'));

function Sheet({ subject, max }: { subject?: Subject; max: number }) {
  const { act } = useData();
  const [name, setName] = useState(subject?.name ?? '');
  const [rows, setRows] = useState<Row[]>(subject?.parts.map(row) ?? [EMPTY]);
  const set = (at: number, key: keyof Row, text: string) => setRows(rows.map((one, i) => (i === at ? { ...one, [key]: text } : one)));
  const save = (event: FormEvent) => {
    event.preventDefault();
    const parts = rows
      .filter((one) => one.name.trim())
      .map((one) => ({ name: one.name.trim(), weight: value(one.weight) || 0, ...(one.min.trim() ? { min: value(one.min) } : {}), ...(one.score.trim() ? { score: value(one.score) } : {}) }));
    if (parts.some((part) => [part.weight, part.min, part.score].some(Number.isNaN))) return void toast('Hay un número mal escrito');
    void act({ action: 'saveSubject', subject: { ...(subject ? { id: subject.id } : {}), name: name.trim(), parts, ...(subject?.bring ? { bring: subject.bring } : {}) } }).then((ok) => {
      if (!ok) return;
      toast('Guardado');
      if (subject) return;
      setName('');
      setRows([EMPTY]);
    });
  };
  return (
    <form className="auto__form" onSubmit={save}>
      <label className="field">
        Asignatura
        <input value={name} onChange={({ target }) => setName(target.value)} maxLength={80} required />
      </label>
      {rows.map((one, at) => (
        <fieldset key={at} className="part">
          <legend className="sr">{one.name || `Parte ${at + 1}`}</legend>
          <label className="field part__name">
            Parte
            <input value={one.name} onChange={({ target }) => set(at, 'name', target.value)} maxLength={80} />
          </label>
          {COLUMNS.map(([key, label]) => (
            <label key={key} className="field">
              {label}
              <input value={one[key]} onChange={({ target }) => set(at, key, target.value)} inputMode="decimal" maxLength={6} data-max={key === 'weight' ? 100 : max} />
            </label>
          ))}
          <button type="button" className="icon" aria-label={`Quitar ${one.name || `la parte ${at + 1}`}`} onClick={() => setRows(rows.filter((_, i) => i !== at))}>
            <Trash aria-hidden="true" />
          </button>
        </fieldset>
      ))}
      <div className="chips chips--wrap">
        <button type="button" className="chip" onClick={() => setRows([...rows, EMPTY])}>
          <Plus aria-hidden="true" /> Otra parte
        </button>
        {subject && (
          <button type="button" className="chip chip--danger" onClick={() => void act({ action: 'deleteSubject', id: subject.id })}>
            <Trash aria-hidden="true" /> Quitar {subject.name}
          </button>
        )}
      </div>
      <button type="submit" className="button">
        Guardar
      </button>
    </form>
  );
}

function Prefs({ uni }: { uni: Uni }) {
  const { act } = useData();
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const travel = String(form.get('travel')).trim();
    const domains = String(form.get('domains'))
      .split(/[\s,]+/)
      .filter(Boolean);
    void act({ action: 'uniPrefs', prefs: { max: value(String(form.get('max'))), pass: value(String(form.get('pass'))), domains, ...(travel ? { travel: Number(travel) } : {}) } }).then(
      (ok) => ok && toast('Guardado'),
    );
  };
  return (
    <Topics title="Tus clases">
      <Topic title="Correo, notas y horarios" text={uni.domains.length ? `Me fío de ${uni.domains.join(', ')}` : 'De qué correos fiarme y con cuánto se aprueba'}>
        <label className="switch">
          <span className="auto__name">
            Preguntarme al salir de clase
            <small>Una vez al día, si te han mandado algo</small>
          </span>
          <input type="checkbox" role="switch" checked={uni.classAsk} onChange={({ target }) => void act({ action: 'uniPrefs', prefs: { classAsk: target.checked } })} />
        </label>
        {/* It is drawn again when what is saved changes, from here or by voice. */}
        <form className="auto__form" onSubmit={save} key={JSON.stringify([uni.max, uni.pass, uni.domains, uni.travel])}>
          <label className="field">
            Correos de tu universidad
            <input name="domains" defaultValue={uni.domains.join(', ')} placeholder="universidad.es" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          </label>
          <label className="field">
            Nota máxima
            <input name="max" type="number" min={1} max={100} step="any" defaultValue={uni.max} required />
          </label>
          <label className="field">
            Se aprueba con
            <input name="pass" type="number" min={0} max={100} step="any" defaultValue={uni.pass} required />
          </label>
          <label className="field">
            Minutos hasta clase
            <input name="travel" type="number" min={0} max={600} defaultValue={uni.travel ?? ''} />
          </label>
          <button type="submit" className="button">
            Guardar
          </button>
        </form>
        {uni.suggested && (
          <button type="button" className="chip" onClick={() => void act({ action: 'uniPrefs', prefs: { domains: [...uni.domains, uni.suggested!] } })}>
            <Plus aria-hidden="true" /> Fiarte de {uni.suggested}
          </button>
        )}
        <p className="empty">Los exámenes y las entregas que lleguen de esos correos los apunto sola. De los demás te pregunto.</p>
      </Topic>
    </Topics>
  );
}

/** His subjects, what he needs in each one and what the mail has told of. */
export default function University({ state }: { state: HelenState }) {
  const { uni = NONE } = state;
  const { act } = useData();
  const marks = uni.subjects.map(average).filter((mark) => mark !== null);
  return (
    <>
      <section>
        <h2>Notas</h2>
        {marks.length > 0 && <Tally text={`Llevas un ${num(marks.reduce((sum, mark) => sum + mark, 0) / marks.length)} de media.`} />}
        {uni.subjects.length === 0 && <p className="empty">Añade una asignatura aquí o dime: «en Redes el parcial vale 40 y el final 60».</p>}
        <div className="topics">
          {uni.subjects.map((subject) => (
            <Topic key={subject.id} title={subject.name} text={verdict(subject, uni)}>
              <Sheet key={JSON.stringify(subject)} subject={subject} max={uni.max} />
            </Topic>
          ))}
          <Topic title="Añadir asignatura">
            <Sheet max={uni.max} />
          </Topic>
        </div>
      </section>
      {uni.exams.length > 0 && (
        <section>
          <h2>Del correo</h2>
          <ul className="plain">
            {uni.exams.map((exam) => {
              const { day, time, room } = exam.ask ?? exam;
              const name = `${TYPES[exam.type]} de ${exam.subject}`;
              const answer = (what: 'apuntar' | 'deshacer' | 'no', label: string) => (
                <button type="button" className="chip" aria-label={`${label}: ${name}`} onClick={() => void act({ action: 'exam', id: exam.id, do: what })}>
                  {label}
                </button>
              );
              return (
                <li key={exam.id}>
                  <span className="plain__two">
                    {name}
                    <small>
                      {[new Date(`${day}T12:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' }), time, room && `aula ${room}`, exam.ask && 'sin apuntar'].filter(Boolean).join(', ')}
                    </small>
                  </span>
                  {exam.ask ? (
                    <>
                      {answer('apuntar', 'Apuntar')}
                      {answer('no', 'No')}
                    </>
                  ) : (
                    answer('deshacer', 'Deshacer')
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <Profesora state={state} />
      <Prefs uni={uni} />
    </>
  );
}
