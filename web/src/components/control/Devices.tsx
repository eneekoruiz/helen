'use client';

import { useState, type FormEvent } from 'react';

import { Camera, Copy, Lock, Moon, Pencil, Play, Power, SkipBack, SkipForward, Trash, Volume1, Volume2, VolumeX, Zap } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { PerfSwitch } from '@/lib/bunker';
import type { HelenState, PcAction, PcState } from '@/lib/contract';
import { ago } from '@/lib/dates';

import DeviceCard from '../DeviceCard';
import { useData } from '../HelenProvider';

const BUTTONS: Array<{ action: PcAction; arg?: string; label: string; Icon: typeof Lock; sure?: string }> = [
  { action: 'volume', arg: 'baja', label: 'Bajar el volumen', Icon: Volume1 },
  { action: 'volume', arg: 'sube', label: 'Subir el volumen', Icon: Volume2 },
  { action: 'volume', arg: 'silencio', label: 'Silenciar', Icon: VolumeX },
  { action: 'media', arg: 'anterior', label: 'Canción anterior', Icon: SkipBack },
  { action: 'media', arg: 'play', label: 'Reproducir o pausar', Icon: Play },
  { action: 'media', arg: 'siguiente', label: 'Canción siguiente', Icon: SkipForward },
  { action: 'lock', label: 'Bloquear', Icon: Lock },
  { action: 'screenshot', label: 'Captura a Telegram', Icon: Camera },
  { action: 'sleep', label: 'Suspender', Icon: Moon, sure: 'Suspender ahora' },
  { action: 'shutdown', label: 'Apagar', Icon: Power, sure: 'Apagar ahora' },
];

function Controls({ device, canWake }: { device: PcState; canWake: boolean }) {
  const { act } = useData();
  const [sure, setSure] = useState<PcAction | null>(null);
  const run = async (action: PcAction, label: string, arg?: string) => {
    setSure(null);
    if (await act({ action: 'device', id: device.id, do: action, ...(arg ? { arg } : {}) })) toast(`${label}: enviado a ${device.name}`);
  };
  if (!device.online)
    return canWake ? (
      <button type="button" className="button" onClick={() => void run('wake', 'Despertar')}>
        <Zap aria-hidden="true" /> Despertarlo
      </button>
    ) : null;
  const allowed = BUTTONS.filter((button) => device.can.includes(button.action));
  if (allowed.length === 0 && !device.can.includes('open'))
    return (
      <p className="empty">
        Solo mira lo que hacen las IA. Para poder controlarlo, escribe en él <code>helen assistant cloud control todo</code>.
      </p>
    );
  const open = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const field = event.currentTarget.elements.namedItem('what') as HTMLInputElement;
    if (field.value.trim()) void run('open', `Abrir ${field.value.trim()}`, field.value.trim());
    field.value = '';
  };
  return (
    <>
      <div className="keys" role="group" aria-label={`Controles de ${device.name}`}>
        {allowed.map(({ action, arg, label, Icon, sure: question }) => (
          <button
            key={label}
            type="button"
            className="key"
            aria-label={sure === action && question ? question : label}
            data-sure={sure === action || undefined}
            onClick={() => (question && sure !== action ? setSure(action) : void run(action, label, arg))}
          >
            <Icon aria-hidden="true" />
            {sure === action && question ? <span>{question}</span> : null}
          </button>
        ))}
      </div>
      {device.can.includes('open') && (
        <form className="quick" onSubmit={open}>
          <input name="what" aria-label={`Abrir algo en ${device.name}`} placeholder="Abrir un programa o una web" enterKeyHint="go" />
          <button type="submit" className="icon icon--send" aria-label="Abrir">
            <Play aria-hidden="true" />
          </button>
        </form>
      )}
    </>
  );
}

function Details({ device }: { device: PcState }) {
  const { act } = useData();
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void act({ action: 'setDevice', id: device.id, name: String(form.get('name')).trim(), always: form.get('always') === 'on' }).then((ok) => ok && toast('Guardado'));
  };
  return (
    <details className="fold">
      <summary>
        <Pencil aria-hidden="true" /> Nombre y uso
      </summary>
      <form className="newjob" onSubmit={save}>
        <label className="field">
          Cómo se llama
          <input name="name" defaultValue={device.name} required maxLength={40} />
        </label>
        <label className="switch">
          Lo dejo siempre encendido
          <input name="always" type="checkbox" role="switch" defaultChecked={device.always} />
        </label>
        <div className="chips">
          <button type="submit" className="button">
            Guardar
          </button>
          <button type="button" className="button button--danger" onClick={() => void act({ action: 'forgetDevice', id: device.id })}>
            <Trash aria-hidden="true" /> Olvidar
          </button>
        </div>
      </form>
    </details>
  );
}

const PACES: Array<{ mode: PerfSwitch; label: string }> = [
  { mode: 'auto', label: 'Según dónde esté' },
  { mode: 'pleno', label: 'A tope' },
  { mode: 'equilibrado', label: 'Equilibrado' },
  { mode: 'silencioso', label: 'Silencioso' },
];
/** How hard they work, and with it the noise they make. What he sets by hand stays until he goes back to the first one. */
function Pace({ perf, devices }: { perf: NonNullable<HelenState['perf']>; devices: PcState[] }) {
  const { act } = useData();
  const deaf = devices.filter(({ can }) => !can.includes('power')).map(({ name }) => name);
  return (
    <section>
      <h2>Ritmo y ruido</h2>
      <div className="chips" role="radiogroup" aria-label="Ritmo de los ordenadores">
        {PACES.map(({ mode, label }) => (
          <button key={mode} type="button" role="radio" aria-checked={perf.manual === mode} className="chip" onClick={() => void act({ action: 'perf', mode }, (state) => ({ ...state, perf: { ...perf, manual: mode, ...(mode === 'auto' ? {} : { mode, why: 'lo has puesto tú' }) } }))}>
            {label}
          </button>
        ))}
      </div>
      <p className="empty">
        Ahora, {PACES.find(({ mode }) => mode === perf.mode)!.label.toLowerCase()}: {perf.why}.
        {deaf.length > 0 && ` ${deaf.join(' y ')} todavía no me ${deaf.length === 1 ? 'deja' : 'dejan'} cambiarlo: escribe allí helen assistant cloud control todo. Solo va en Windows.`}
      </p>
    </section>
  );
}

const copy = (text: string) =>
  void navigator.clipboard.writeText(text).then(
    () => toast('Copiado'),
    () => toast.error('El navegador no deja copiar aquí.'),
  );

/** What he copies on one device and pastes on another. It is not a place to keep things. */
function Clips({ clips }: { clips: NonNullable<HelenState['clips']> }) {
  const { act } = useData();
  const now = useNow();
  const leave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    void act({ action: 'clip', text: String(new FormData(form).get('text')) }).then((done) => done && form.reset());
  };
  return (
    <section>
      <h2>Portapapeles compartido</h2>
      <p className="empty">Lo que dejes aquí lo coges desde otro aparato durante media hora. Nada de contraseñas.</p>
      <form className="spots__looks" onSubmit={leave}>
        <label className="field">
          <span className="sr">Qué dejas</span>
          <textarea name="text" rows={2} maxLength={4000} required placeholder="Pega aquí un texto o un enlace" />
        </label>
        <button type="submit" className="button">
          Dejarlo
        </button>
      </form>
      {clips.length > 0 && (
        <ul className="plain" aria-label="Lo que hay en el portapapeles">
          {clips.toReversed().map(({ id, text, from, at }) => (
            <li key={id}>
              <span className="plain__two">
                {text.length > 120 ? `${text.slice(0, 120)}…` : text}
                <small>
                  {from}, {ago(at, now)}
                </small>
              </span>
              <button type="button" className="chip" onClick={() => copy(text)}>
                <Copy aria-hidden="true" /> Copiar
              </button>
              <button type="button" className="icon" aria-label="Quitarlo del portapapeles" onClick={() => void act({ action: 'dropClip', id })}>
                <Trash aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The code of one that joins, and what to write there. */
function Join() {
  const { act } = useData();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const ask = () => {
    setBusy(true);
    void act({ action: 'pairDevice' }).then((done) => {
      setBusy(false);
      if (done?.code) setCode(done.code);
    });
  };
  const command = `helen conectar --codigo ${code}`;
  return (
    <section>
      <h2>Añadir un ordenador</h2>
      <p className="empty">Instala Helen en él, pide un código y escribe allí la línea que sale.</p>
      {code ? (
        <>
          <p className="join">
            <code>{command}</code>
          </p>
          <div className="chips">
            <button
              type="button"
              className="chip"
              onClick={() => copy(command)}
            >
              <Copy aria-hidden="true" /> Copiar
            </button>
            <button type="button" className="chip" onClick={ask} disabled={busy}>
              Otro código
            </button>
          </div>
          <p className="empty">Vale diez minutos y una sola vez. Cuando se conecte sale arriba.</p>
        </>
      ) : (
        <button type="button" className="button" onClick={ask} disabled={busy}>
          {busy ? 'Un momento…' : 'Darme un código'}
        </button>
      )}
    </section>
  );
}

export default function Devices({ state }: { state: HelenState }) {
  const { devices } = state;
  return (
    <>
      {devices.map((device) => (
        <DeviceCard key={device.id} device={device} brief>
          <Controls device={device} canWake={devices.some((other) => other.online && other.id !== device.id && other.can.includes('wake'))} />
          <Details device={device} />
        </DeviceCard>
      ))}
      {state.perf && devices.length > 0 && <Pace perf={state.perf} devices={devices} />}
      <Clips clips={state.clips ?? []} />
      <Join />
    </>
  );
}
