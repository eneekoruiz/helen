'use client';

/** What her app for the phone does by itself, with its switches. Only inside the app. */
import { useCallback, useEffect, useState } from 'react';

import { toast } from 'sonner';

import { keepInStep, leaveApp, turn, type What } from '@/lib/client/phone';

import { useData } from './HelenProvider';

const DOES: Record<What, { name: string; does: string }> = {
  places: { name: 'Mis sitios', does: 'Apunta cuándo llegas a los que tienes guardados y cuándo te vas, y por dónde andas, con la app cerrada. Casi no gasta batería.' },
  steps: { name: 'Mis pasos', does: 'Le cuenta los de cada día.' },
  siri: { name: 'Siri', does: 'Di «Oye Siri, pregúntale a Helen» y háblale. Te contesta en voz alta sin abrir nada.' },
  timers: { name: 'Temporizadores', does: 'Suenan a su hora con la app cerrada y sin conexión.' },
  health: { name: 'Salud', does: 'Le cuenta tus pasos, tu sueño, tu pulso y tu peso cuando la abres. Allí no escribe nada.' },
  reminders: { name: 'Recordatorios de Apple', does: 'Lo urgente y lo que tiene hora suena también en los del iPhone, y lo que apuntas allí con Siri entra aquí.' },
  home: { name: 'Casa de Apple', does: 'Enciende y apaga desde Control lo que tengas en la app Casa.' },
  car: { name: 'Dónde dejo el coche', does: 'Al apagarlo se va su Bluetooth, y guarda dónde estás.' },
  reminders: { name: 'Recordatorios de Apple', does: 'Lee y apunta en tus listas de Apple, para que suenen con el aviso del sistema. Solo en la app del iPhone.' },
  health: { name: 'Salud', does: 'Lee pasos, sueño, pulso y peso de Salud. Solo lectura, y lo que no compartas no sale.' },
  home: { name: 'Casa', does: 'Enciende y apaga lo de HomeKit. Solo responde en tu red de casa o a través de un concentrador.' },
};
const ALLOWED: Record<HelenAppSwitch['allowed'], string> = {
  yes: 'Con permiso.',
  ask: 'Al encenderlo te pide permiso.',
  part: 'Permiso a medias: así solo se entera con la app abierta. En los ajustes del móvil, Ubicación, elige «Siempre» y deja puesta la exacta.',
  no: 'Sin permiso. Se lo das en los ajustes del móvil.',
};

/** Tells the app what has changed in her. `blue`: she is at the top of the page. */
export function InStep({ blue }: { blue: boolean }) {
  const { session, state } = useData();
  const now = session?.signedIn && !session.locked && state ? JSON.stringify({ spots: state.places?.spots ?? [], timers: state.timers }) : null;
  useEffect(() => {
    if (window.HelenApp && now) void keepInStep(window.HelenApp, JSON.parse(now)).catch(() => undefined);
  }, [now]);
  useEffect(() => void window.HelenApp?.bars(blue).catch(() => undefined), [blue]);
  return null;
}

/** Which of his Bluetooth devices is the car. */
function Car({ app, id, show }: { app: HelenApp; id?: string; show(status: HelenAppStatus): void }) {
  const [cars, setCars] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    void app.cars().then(setCars, () => undefined);
  }, [app]);
  return (
    <label className="field">
      Cuál es el del coche
      <select value={id ?? ''} onChange={(event) => void app.setCar(event.target.value).then(show)}>
        <option value="" disabled>
          {cars.length ? 'Elige uno' : 'No tienes ninguno vinculado'}
        </option>
        {cars.map((car) => (
          <option key={car.id} value={car.id}>
            {car.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function MobileApp({ app }: { app: HelenApp }) {
  const { state } = useData();
  const [status, setStatus] = useState<HelenAppStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const look = useCallback(() => void app.status().then(setStatus, () => undefined), [app]);
  // He may come back from the settings of the phone, where it is really decided.
  useEffect(() => {
    look();
    window.addEventListener('helenapp', look);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.removeEventListener('helenapp', look);
      document.removeEventListener('visibilitychange', look);
    };
  }, [look]);
  if (!status) return null;

  const change = async (what: What, on: boolean) => {
    setBusy(true);
    // It moves with his finger. What the phone says afterwards is what stays.
    setStatus({ ...status, [what]: { ...status[what]!, on } });
    try {
      setStatus(await turn(app, what, on));
      if (what === 'timers' && on && state) await keepInStep(app, { spots: state.places?.spots ?? [], timers: state.timers });
    } catch (error) {
      toast.error(error instanceof Error && error.message !== 'failed' ? error.message : 'El móvil no ha querido. Prueba otra vez.');
      look();
    } finally {
      setBusy(false);
    }
  };
  const all = (Object.keys(DOES) as What[]).flatMap((what) => (status[what] ? [{ what, ...DOES[what], ...status[what] }] : []));
  const located = state?.places?.spots.some(({ lat }) => lat !== undefined);
  return (
    <section id="app">
      <h2>App del móvil</h2>
      <p>Lo que una web no puede hacer. Enciende solo lo que quieras.</p>
      {all.map(({ what, name, does, on, allowed }) => (
        <label key={what} className="switch">
          <span className="auto__name">
            {name}
            <small>{does}</small>
            <small className={on && allowed !== 'yes' ? 'error' : undefined}>{ALLOWED[allowed]}</small>
          </span>
          <input type="checkbox" role="switch" checked={on} disabled={busy} onChange={(event) => void change(what, event.target.checked)} />
        </label>
      ))}
      {status.car?.on && status.car.allowed === 'yes' && <Car app={app} id={status.car.id} show={setStatus} />}
      {status.places.on && !located && (
        <p>
          Todavía no tienes ningún sitio con ubicación. <a href="#sitios">Añade el primero</a>.
        </p>
      )}
      {!status.car && status.places.on && <p>Para guardar solo dónde dejas el coche: en Atajos, crea una automatización «Bluetooth» con el de tu coche, elige «Se desconecta» y añade la acción «He aparcado» de Helen.</p>}
      {status.waiting > 0 && <p>{status.waiting === 1 ? 'Hay una cosa' : `Hay ${status.waiting} cosas`} por contarle. Salen solas en cuanto haya conexión.</p>}
      <div className="chips">
        {all.some(({ on, allowed }) => on && allowed !== 'yes') && (
          <button type="button" className="button" onClick={() => void app.openSettings()}>
            Abrir los ajustes del móvil
          </button>
        )}
        <button type="button" className="button" onClick={() => (sure ? void leaveApp(app).catch(() => undefined).then(() => app.forget()) : setSure(true))}>
          {sure ? 'Sí, y olvidar todo en este móvil' : 'Usar otra dirección'}
        </button>
      </div>
    </section>
  );
}
