'use client';

/** His places, what she looks at of his day, and what his iPhone has to send. */
import { useState, type FormEvent } from 'react';

import { ChevronDown, Plus, Trash } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import { api } from '@/lib/client/api';
import type { Balance, Spot, SpotType, Thing } from '@/lib/contract';
import { ago } from '@/lib/dates';
import { capital } from '@/lib/diet';

import { CopyLine } from './Connection';
import { useData } from './HelenProvider';
import EditSheet from './mano/EditSheet';
import { mapsTo, position } from './PlaceCards';

const TYPES: ReadonlyArray<readonly [SpotType, string]> = [
  ['casa', 'Casa'],
  ['estudio', 'Estudio'],
  ['deporte', 'Deporte'],
  ['clase', 'Clase'],
  ['trabajo', 'Trabajo'],
  ['otro', 'Otro'],
];
const THINGS: ReadonlyArray<readonly [Thing, string]> = [
  ['estudio', 'Estudio'],
  ['cuerpo', 'Cuerpo'],
  ['bienestar', 'Bienestar'],
  ['casa', 'Casa'],
  ['gente', 'Contestar a la gente'],
];

function SpotForm({ spot, onClose }: { spot?: Spot; onClose(): void }) {
  const { act } = useData();
  return (
    <EditSheet
      title={spot?.id ? 'Cambiar el sitio' : 'Nuevo sitio'}
      onClose={onClose}
      fields={[
        { name: 'name', label: 'Cómo lo llamas', value: spot?.name, max: 40, required: true },
        { name: 'type', label: 'Qué es', kind: 'select', value: spot?.type ?? 'otro', options: TYPES },
        { name: 'radius', label: 'Metros alrededor', kind: 'number', value: spot?.radius ?? 150, min: 30, max: 2000, required: true },
        ...(spot && !spot.id ? [] : [{ name: 'here', label: 'Está donde estoy ahora', kind: 'switch' as const, value: false }]),
      ]}
      save={async (values, tell) => {
        let where: { lat?: number; lon?: number } = spot?.lat === undefined ? {} : { lat: spot.lat, lon: spot.lon };
        if (values.here) {
          try {
            const { lat, lon } = await position();
            where = { lat, lon };
          } catch (error) {
            tell(error instanceof Error ? error.message : 'No ha podido ser.');
            return null;
          }
        }
        return act(
          { action: 'saveSpot', spot: { ...(spot?.id ? { id: spot.id } : {}), name: values.name!, type: values.type as SpotType, radius: Math.round(Number(values.radius)), ...where } },
          undefined,
          tell,
        );
      }}
      remove={spot?.id ? { label: 'Borrar', sure: 'Se borra también el tiempo que has pasado allí.', run: (tell) => act({ action: 'deleteSpot', id: spot.id }, undefined, tell) } : undefined}
    />
  );
}

/** When she says it and what she looks at. */
function Looks({ balance }: { balance: Balance }) {
  const { act, state } = useData();
  const routine = state?.automations.find(({ kind }) => kind === 'equilibrio');
  const change = (next: Partial<NonNullable<typeof routine>>) => {
    if (!routine) return;
    const { id, kind, name, what, on, at, days } = { ...routine, ...next };
    void act({ action: 'saveAutomation', automation: { id, kind, name, what, on, at, days } });
  };
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void act({ action: 'setBalance', balance: { things: THINGS.map(([thing]) => thing).filter((thing) => form.has(thing)), steps: Number(form.get('steps')), hours: Number(form.get('hours')) } }).then(
      (done) => done && toast('Guardado'),
    );
  };
  return (
    <>
      <p className="empty">Cada tarde miro si hay algo a cero y te propongo lo mínimo. Como mucho, un aviso al día.</p>
      {routine && (
        <>
          <div className="plain">
            <label className="switch">
              Avisarme
              <input type="checkbox" role="switch" checked={routine.on} onChange={(event) => change({ on: event.target.checked })} />
            </label>
          </div>
          <label className="field">
            A qué hora
            <input type="time" key={routine.at} defaultValue={routine.at} onBlur={(event) => event.target.value && event.target.value !== routine.at && change({ at: event.target.value })} />
          </label>
        </>
      )}
      <form className="spots__looks" key={JSON.stringify(balance)} onSubmit={save}>
        <fieldset>
          <legend>Qué miro</legend>
          {THINGS.map(([thing, label]) => (
            <label key={thing}>
              <input type="checkbox" name={thing} defaultChecked={balance.things.includes(thing)} /> {label}
            </label>
          ))}
        </fieldset>
        <label className="field">
          Pasos al día
          <input type="number" name="steps" min={500} max={100000} step={1} required defaultValue={balance.steps} />
        </label>
        <label className="field">
          Horas de estudio que ya son bastantes
          <input type="number" name="hours" min={1} max={14} step={1} required defaultValue={balance.hours} />
        </label>
        <button type="submit" className="button">
          Guardar
        </button>
      </form>
    </>
  );
}

/** What to set up on the iPhone so that she knows without him saying it. */
function Shortcuts({ origin }: { origin: string }) {
  const [fresh, setFresh] = useState('');
  const create = async () => {
    try {
      setFresh((await api<{ token: string }>('/api/devices', { name: 'Atajos' })).token);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se ha podido crear la clave.');
    }
  };
  return (
    <>
      <p>Todos usan la misma acción, «Obtener contenido de URL», con método POST, cuerpo JSON y esta dirección:</p>
      <CopyLine text={`${origin}/api/aqui`} />
      {fresh ? (
        <>
          <p>En Cabeceras, Authorization con este valor. Solo se enseña esta vez:</p>
          <CopyLine text={`Bearer ${fresh}`} />
        </>
      ) : (
        <button type="button" className="button" onClick={() => void create()}>
          Crear la clave para los Atajos
        </button>
      )}
      <h3>Llegar y salir de un sitio</h3>
      <ol>
        <li>En Atajos, pestaña Automatización, crea una con «Llegada», elige el sitio y marca «Ejecutar inmediatamente».</li>
        <li>
          En el cuerpo pon <code>que</code> con <code>llego</code> y <code>sitio</code> con su nombre, por ejemplo <code>biblioteca</code>.
        </li>
        <li>
          Para que sepa dónde está, añade antes «Obtener ubicación actual» y manda <code>lat</code> (Latitud) y <code>lon</code> (Longitud).
        </li>
        <li>
          Repite con «Salida» y <code>que</code> con <code>salgo</code>.
        </li>
      </ol>
      <h3>Dónde queda el coche</h3>
      <ol>
        <li>Automatización «Bluetooth»: elige el del coche, «Se desconecta» y «Ejecutar inmediatamente».</li>
        <li>Añade «Obtener ubicación actual».</li>
        <li>
          Manda <code>que</code> con <code>coche</code>, <code>lat</code> y <code>lon</code>.
        </li>
      </ol>
      <h3>Los pasos de cada día</h3>
      <ol>
        <li>Automatización «Hora del día», a las 18:45, cada día, «Ejecutar inmediatamente».</li>
        <li>Añade «Buscar muestras de salud»: tipo Pasos, fecha de inicio «es hoy».</li>
        <li>Añade «Calcular estadísticas» y elige Suma.</li>
        <li>
          Manda <code>que</code> con <code>salud</code> y <code>pasos</code> con el resultado. Si añades <code>lat</code> y <code>lon</code>, también sabré si estás de viaje.
        </li>
      </ol>
      <p>Las claves se quitan en «Siri en el iPhone».</p>
    </>
  );
}

export default function Spots({ origin }: { origin: string }) {
  const { act, state } = useData();
  const now = useNow();
  const [form, setForm] = useState<Spot | 'new' | null>(null);
  if (!state?.balance) return null;
  const { spots = [], often = [], car, health } = state.places ?? {};
  return (
    <section id="sitios" className="spots">
      {often.length > 0 && (
        <>
          <h2>Sitios que repites</h2>
          <ul className="plain">
            {often.map((one) => (
              <li key={one.id}>
                <a className="plain__two plain__open" href={`https://maps.apple.com/?q=Este%20sitio&ll=${one.lat},${one.lon}`} target="_blank" rel="noreferrer">
                  {one.type === 'casa' ? '¿Tu casa?' : one.type === 'trabajo' ? '¿Tu trabajo?' : 'Sin nombre'}
                  <small>
                    {one.days} días, {one.minutes < 60 ? `${one.minutes} min` : `${Math.round(one.minutes / 60)} h`} cada vez. Verlo en el mapa
                  </small>
                </a>
                <button type="button" className="chip" onClick={() => setForm({ id: '', name: one.type === 'otro' ? '' : one.type, type: one.type, lat: one.lat, lon: one.lon, radius: 150 })}>
                  Guardarlo
                </button>
                <button type="button" className="icon" aria-label="No me preguntes por este sitio" onClick={() => void act({ action: 'often', id: one.id })}>
                  <Trash aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {spots.length === 0 && <p className="empty">Todavía ninguno. Dime «guarda este sitio como la biblioteca», o añádelo aquí.</p>}
      <ul className="plain">
        {spots.map((spot) => (
          <li key={spot.id}>
            <button type="button" className="plain__two plain__open" onClick={() => setForm(spot)}>
              {capital(spot.name)}
              <small>
                {TYPES.find(([type]) => type === spot.type)?.[1]}
                {spot.lat === undefined ? ', sin ubicación' : `, ${spot.radius} m`}
                {spot.last ? `, ${ago(spot.last, now)}` : ''}
              </small>
            </button>
          </li>
        ))}
        {car && (
          <li>
            <span className="plain__two">
              El coche{car.note ? `: ${car.note}` : ''}
              <small>{ago(car.at, now)}</small>
            </span>
            {car.lat !== undefined && (
              <a className="plain__side link" href={mapsTo({ lat: car.lat, lon: car.lon! })} target="_blank" rel="noreferrer">
                Ir
              </a>
            )}
            <button type="button" className="icon" aria-label="Olvidar dónde está el coche" onClick={() => void act({ action: 'forgetCar' })}>
              <Trash aria-hidden="true" />
            </button>
          </li>
        )}
      </ul>
      <button type="button" className="chip chip--start" onClick={() => setForm('new')}>
        <Plus aria-hidden="true" /> Añadir sitio
      </button>
      <h2>Tu equilibrio</h2>
      <Looks balance={state.balance} />
      {health?.steps !== undefined && (
        <p className="empty">
          Lo último del iPhone: {health.steps.toLocaleString('es-ES')} pasos el {new Date(`${health.day}T12:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}.
        </p>
      )}
      <details className="fold">
        <summary>
          Atajos del iPhone <ChevronDown aria-hidden="true" />
        </summary>
        <Shortcuts origin={origin} />
      </details>
      {form && <SpotForm spot={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </section>
  );
}
