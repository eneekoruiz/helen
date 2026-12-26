'use client';

import { useState, type FormEvent } from 'react';

import { toast } from 'sonner';

import type { QuietConfig } from '@/lib/contract';

import { useData } from './HelenProvider';

/** Quiet hours and the daily maximum of notices. */

const FACTORY: QuietConfig = { from: '23:00', to: '08:00' };

function QuietForm({ quiet, sent }: { quiet: QuietConfig; sent?: number }) {
  const { act } = useData();
  const [from, setFrom] = useState(quiet.from);
  const [to, setTo] = useState(quiet.to);
  const [max, setMax] = useState(quiet.max ?? 0);
  const save = (event: FormEvent) => {
    event.preventDefault();
    const next = { from, to, max };
    void act({ action: 'setQuiet', quiet: next }, (state) => ({ ...state, quiet: next })).then((done) => done && toast('Guardado'));
  };
  return (
    <form onSubmit={save}>
      <label className="field">
        Desde
        <input type="time" required value={from} onChange={(event) => setFrom(event.target.value)} />
      </label>
      <label className="field">
        Hasta
        <input type="time" required value={to} onChange={(event) => setTo(event.target.value)} />
      </label>
      <label className="field">
        Máximo de avisos al día
        <input type="number" min={0} max={100} step={1} value={max} onChange={(event) => setMax(Math.max(0, Math.floor(Number(event.target.value) || 0)))} />
      </label>
      <p>
        0 es sin límite. {sent === undefined ? '' : `Hoy van ${sent}. `}Lo que pase del máximo espera y llega junto al día siguiente. Si pones la misma hora en las dos, no hay horas tranquilas.
      </p>
      <button type="submit" className="button">
        Guardar
      </button>
    </form>
  );
}

/** When she keeps quiet: at these hours, in a meeting and past the daily maximum, notices that are not urgent wait. */
export default function Quiet() {
  const { state } = useData();
  if (!state) return null;
  const { quiet = FACTORY, quietSent } = state;
  return (
    <section id="tranquilo">
      <h2>Modo tranquilo</h2>
      <p>
        En estas horas, y mientras estás en una cita, los avisos que no son urgentes esperan y llegan juntos después. Los temporizadores y lo que tiene hora suenan igual.
      </p>
      <QuietForm key={`${quiet.from}-${quiet.to}-${quiet.max ?? 0}`} quiet={quiet} sent={quietSent} />
    </section>
  );
}
