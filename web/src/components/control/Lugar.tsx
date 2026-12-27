'use client';

import { useState } from 'react';

import { ExternalLink, RefreshCw, Trash } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { HelenState } from '@/lib/contract';
import { ago, clock, dayKey, dayName, when } from '@/lib/dates';
import { hoursOn, lasting, sayHours, type Change, type PlaceHours, type ReglasView, type Who } from '@/lib/reglas';

import { useData } from '../HelenProvider';
import Tally from '../Tally';

const WHO: Record<Who, string> = { helen: 'Helen', muse: 'Muse' };

function Where({ him, still }: Pick<ReglasView, 'him' | 'still'>) {
  const now = useNow();
  const since = him.since ? ` desde ${when(him.since, false, now)}` : '';
  return (
    <section>
      <Tally text={him.where === 'desconocida' ? 'No sé dónde estás ahora mismo.' : `Estás ${him.where === 'casa' ? 'en casa' : him.place ? `en ${him.place}` : 'fuera de casa'}${since}.`} />
      {him.where === 'desconocida' && <p className="empty">Me lo cuenta la app del iPhone cuando la tengas, o Muse si está conectada.</p>}
      {still !== null && <p className="empty">{still < 5 ? 'Te acabas de mover.' : `Llevas ${lasting(still * 60_000)} sin moverte.`}</p>}
    </section>
  );
}

const LASTS = [30, 45, 60, 75, 90, 120, 150, 180];
function Laundry({ laundry }: Pick<ReglasView, 'laundry'>) {
  const { act } = useData();
  const now = useNow();
  const [minutes, setMinutes] = useState(60);
  const put = () => void act({ action: 'laundry', do: 'puesta', minutes }).then((done) => done && toast('Apuntada. Te aviso cuando acabe.'));
  const hung = () => void act({ action: 'laundry', do: 'tendida' }, (state) => ({ ...state, reglas: state.reglas && { ...state.reglas, laundry: undefined } })).then((done) => done && toast('Hecho. No te digo nada más.'));
  const over = laundry && lasting(now.getTime() - Date.parse(laundry.endsAt));
  return (
    <section>
      <h2>Lavadora</h2>
      {laundry && <p>{laundry.state === 'lavando' ? `Acaba a las ${clock(laundry.endsAt)}.` : laundry.state === 'otra_vez' ? `Acabó hace ${over} y ya olerá a humedad: toca ponerla otra vez.` : `Acabó hace ${over} y está sin tender.`}</p>}
      <div className="chips">
        {laundry && (
          <button type="button" className="button button--main" onClick={hung}>
            Ya está tendida
          </button>
        )}
        {(!laundry || laundry.state === 'otra_vez') && (
          <>
            <label className="field field--short">
              <span className="sr">Cuánto tarda</span>
              <select value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
                {LASTS.map((value) => (
                  <option key={value} value={value}>
                    {lasting(value * 60_000)}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="button" onClick={put}>
              Acabo de ponerla
            </button>
          </>
        )}
      </div>
    </section>
  );
}

function RuleRow({ rule }: { rule: ReglasView['rules'][number] }) {
  const { act } = useData();
  const change = (part: Partial<Pick<typeof rule, 'on' | 'by'>>) =>
    void act({ action: 'rule', id: rule.id, ...part }, (state) => ({ ...state, reglas: state.reglas && { ...state.reglas, rules: state.reglas.rules.map((one) => (one.id === rule.id ? { ...one, ...part } : one)) } }));
  return (
    <li className="auto" data-on={rule.on}>
      <label className="switch">
        <span className="auto__name">
          {rule.name}
          <small>{rule.does}</small>
        </span>
        <input type="checkbox" role="switch" checked={rule.on} onChange={(event) => change({ on: event.target.checked })} />
      </label>
      {rule.on && (
        <details className="fold">
          <summary>La da {WHO[rule.by]}. Cambiar</summary>
          <div className="auto__form">
            <label className="field">
              Quién avisa
              <select value={rule.by} onChange={(event) => change({ by: event.target.value as Who })}>
                <option value="helen">Helen</option>
                <option value="muse">Muse</option>
              </select>
            </label>
            {rule.params.map(({ id, name, unit, value, min, max }) => (
              <label key={id} className="field">
                {name} ({unit === 'h' ? 'horas' : 'minutos'})
                <input
                  type="number"
                  inputMode="numeric"
                  min={min}
                  max={max}
                  defaultValue={value}
                  onBlur={({ currentTarget: input }) => {
                    const next = input.valueAsNumber;
                    if (next === value) return;
                    if (!input.reportValidity() || !Number.isFinite(next)) return void (input.value = String(value));
                    void act({ action: 'rule', id: rule.id, params: { [id]: next } }).then((done) => done && toast('Guardado. Se lo dejo dicho a Muse.'));
                  }}
                />
              </label>
            ))}
          </div>
        </details>
      )}
    </li>
  );
}

function Hours({ place }: { place: PlaceHours }) {
  const { act } = useData();
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const today = dayKey(now);
  const { hours, why, less } = hoursOn(place, today);
  const next = place.special.filter(({ day }) => day > today).slice(0, 4);
  const look = () => {
    setBusy(true);
    void act({ action: 'placeHours', do: 'mirar', id: place.id })
      .then((done) => done && toast('Mirado en su web'))
      .finally(() => setBusy(false));
  };
  return (
    <li>
      <span className="plain__two">
        {place.name}
        <small>
          Hoy, {sayHours(hours)}
          {less && why ? ` (${why})` : ''}
        </small>
        {next.map(({ day, hours: odd, why: reason }) => (
          <small key={day}>
            {dayName(`${day}T12:00:00`, now)}, {sayHours(odd)}
            {reason ? ` (${reason})` : ''}
          </small>
        ))}
        <small className={place.problem ? 'error' : undefined}>{place.problem ?? (place.checkedAt ? `Mirado en su web ${ago(place.checkedAt, now)}` : place.sources.length ? 'Todavía no he mirado su web' : 'Es lo que me has dicho: sin su web no veo los festivos')}</small>
        {place.sources[0] && (
          <a className="link" href={place.sources[0]} target="_blank" rel="noreferrer">
            Su web <ExternalLink aria-hidden="true" />
          </a>
        )}
      </span>
      {place.sources.length > 0 && (
        <button type="button" className="icon" aria-label={`Mirar ahora el horario de ${place.name}`} disabled={busy} onClick={look}>
          <RefreshCw className={busy ? 'spin' : undefined} aria-hidden="true" />
        </button>
      )}
      <button type="button" className="icon" aria-label={`Quitar el horario de ${place.name}`} onClick={() => void act({ action: 'placeHours', do: 'quitar', id: place.id })}>
        <Trash aria-hidden="true" />
      </button>
    </li>
  );
}

const STATUS: Record<Change['status'], string> = { pendiente: 'todavía no lo ha confirmado', aplicado: 'ya lo hace igual', no_aplica: 'dice que no le toca' };
function ChangeRow({ change: { id, at, from, what, why, status, note } }: { change: Change }) {
  const { act } = useData();
  const now = useNow();
  const answer = (said: 'aplicado' | 'no_aplica') => void act({ action: 'ruleChange', id, status: said }, (state) => ({ ...state, reglas: state.reglas && { ...state.reglas, changes: state.reglas.changes.map((one) => (one.id === id ? { ...one, status: said } : one)) } }));
  return (
    <li>
      <span className="plain__two">
        {what}
        {why && <small>Porque {why}</small>}
        <small>
          Lo cambió {WHO[from]} {ago(at, now)}; {WHO[from === 'helen' ? 'muse' : 'helen']} {STATUS[status]}
          {note ? `: ${note}` : ''}
        </small>
        {status === 'pendiente' && from === 'muse' && (
          <span className="chips">
            <button type="button" className="chip" onClick={() => answer('aplicado')}>
              Helen ya lo hace así
            </button>
            <button type="button" className="chip" onClick={() => answer('no_aplica')}>
              No le toca
            </button>
          </span>
        )}
      </span>
    </li>
  );
}

/** The notices that depend on where he is, who gives each one, and what one of his two assistants has changed for the other. */
export default function Lugar({ state }: { state: HelenState }) {
  const view = state.reglas;
  if (!view) return <p className="empty">Todavía no hay nada que contar aquí.</p>;
  return (
    <>
      <Where him={view.him} still={view.still} />
      <Laundry laundry={view.laundry} />
      <section>
        <h2>Avisos</h2>
        <ul className="autos">
          {view.rules.map((rule) => (
            <RuleRow key={rule.id} rule={rule} />
          ))}
        </ul>
      </section>
      <section>
        <h2>Horarios</h2>
        {view.hours.length > 0 ? (
          <ul className="plain">
            {view.hours.map((place) => (
              <Hours key={place.id} place={place} />
            ))}
          </ul>
        ) : (
          <p className="empty">Dile a Helen el horario de tu gimnasio y su web oficial, y te avisa solo los días que cierre o abra menos.</p>
        )}
      </section>
      {view.changes.length > 0 && (
        <section>
          <h2>Lo que habéis cambiado</h2>
          <ul className="plain">
            {view.changes.map((change) => (
              <ChangeRow key={change.id} change={change} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
