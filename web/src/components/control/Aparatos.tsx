'use client';

import { useCallback, useRef, useState } from 'react';

import Link from 'next/link';

import { ChevronDown } from 'lucide-react';
import { toast } from 'sonner';

import { agree, howIs, type DeviceKind, type HomeAction, type HomeOrder, type House } from '@/lib/casa';
import { api } from '@/lib/client/api';
import { clock } from '@/lib/dates';

import { useData } from '../HelenProvider';
import Topic from '../Topic';

type Thing = House['devices'][number];

/** What its level is: how bright, how open, how fast or how loud. */
const LEVELS: Partial<Record<DeviceKind, string>> = { light: 'Brillo', cover: 'Apertura', fan: 'Velocidad', media: 'Volumen' };
const COLORS = ['blanco cálido', 'blanco neutro', 'blanco frío', 'rojo', 'naranja', 'amarillo', 'verde', 'turquesa', 'azul', 'violeta', 'rosa'];
const DEGREES = Array.from({ length: 22 }, (_, i) => 5 + i);
const MOVES: Array<{ action: HomeAction; label: string }> = [
  { action: 'open', label: 'Abrir' },
  { action: 'stop', label: 'Parar' },
  { action: 'close', label: 'Cerrar' },
];

function Controls({ thing, busy, tell }: { thing: Thing; busy: boolean; tell: (order: Omit<HomeOrder, 'entityId'>) => void }) {
  const { name, kind, can, level, target } = thing;
  const [sure, setSure] = useState(false);
  const level_ = LEVELS[kind] ?? 'Nivel';
  const off = busy || thing.state === 'unavailable';
  return (
    <>
      {kind === 'scene' && (
        <button type="button" className="chip" disabled={off} onClick={() => tell({ action: 'turn_on' })}>
          Ponerla en marcha
        </button>
      )}
      {can.includes('open') && (
        <div className="chips" role="group" aria-label={`Mandos de ${name}`}>
          {MOVES.filter(({ action }) => can.includes(action)).map(({ action, label }) => {
            // What it opens is the house: one tap by mistake is not enough.
            const asks = action === 'open' && (kind === 'door' || kind === 'lock');
            return (
              <button
                key={action}
                type="button"
                className="chip"
                disabled={off}
                onClick={() => {
                  setSure(asks && !sure);
                  if (!asks || sure) tell({ action });
                }}
              >
                {asks && sure ? 'Abrir ahora' : label}
              </button>
            );
          })}
        </div>
      )}
      {(['set_level', 'set_color', 'set_temperature'] as const).some((action) => can.includes(action)) && (
        <details className="fold">
          <summary>
            Ajustar <ChevronDown aria-hidden="true" />
          </summary>
          {can.includes('set_level') && (
            <label className="field">
              {level_}
              {/* It is told when he lets go, not at every step of the way. */}
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                key={level}
                defaultValue={level ?? 50}
                disabled={off}
                onPointerUp={(event) => tell({ action: 'set_level', level: Number(event.currentTarget.value) })}
                onKeyUp={(event) => event.key.startsWith('Arrow') && tell({ action: 'set_level', level: Number(event.currentTarget.value) })}
              />
            </label>
          )}
          {can.includes('set_color') && (
            <label className="field">
              Color
              <select value="" disabled={off} onChange={(event) => tell({ action: 'set_color', color: event.target.value })}>
                <option value="" disabled>
                  Elige uno
                </option>
                {COLORS.map((color) => (
                  <option key={color}>{color}</option>
                ))}
              </select>
            </label>
          )}
          {can.includes('set_temperature') && (
            <label className="field">
              Temperatura
              <select value={target ?? ''} disabled={off} onChange={(event) => tell({ action: 'set_temperature', temperature: Number(event.target.value) })}>
                {(target === undefined || !DEGREES.includes(target)) && (
                  <option value={target ?? ''} disabled>
                    {target === undefined ? 'Elige una' : `${target} °C`}
                  </option>
                )}
                {DEGREES.map((degrees) => (
                  <option key={degrees} value={degrees}>
                    {degrees} °C
                  </option>
                ))}
              </select>
            </label>
          )}
        </details>
      )}
    </>
  );
}

/** Everything he has at home, whoever makes it, with how each thing is now. What it says afterwards is what stays, not what he has tapped. */
export default function Aparatos() {
  const { session } = useData();
  const [house, setHouse] = useState<House | null>(null);
  const [wrong, setWrong] = useState('');
  const [busy, setBusy] = useState('');
  const later = useRef<ReturnType<typeof setTimeout>>(undefined);
  const features = session?.features;
  const connected = Boolean(features?.meross || features?.homeAssistant);

  const look = useCallback(async () => {
    try {
      setHouse(await api<House>('/api/casa'));
      setWrong('');
    } catch (error) {
      setWrong(error instanceof Error ? error.message : 'No he podido mirar tu casa.');
    }
  }, []);
  const tell = async (thing: Thing, order: Omit<HomeOrder, 'entityId'>) => {
    setBusy(thing.entityId);
    try {
      const { device, said } = await api<{ device: Thing; said: string }>('/api/casa', { ...order, adapter: thing.adapter, entityId: thing.entityId });
      setHouse((now) => now && { ...now, devices: now.devices.map((one) => (one.entityId === device.entityId ? device : one)) });
      toast(said);
      // A blind or a garage takes its time: how it ended is seen by asking again.
      if (device.state === 'opening' || device.state === 'closing') {
        clearTimeout(later.current);
        later.current = setTimeout(() => void look(), 15_000);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No ha podido ser.');
      await look();
    } finally {
      setBusy('');
    }
  };

  return (
    <Topic title="Luces y aparatos" text={connected ? 'Cómo está cada uno, y encenderlos' : 'Con Meross o Home Assistant'} onOpen={() => connected && void look()}>
      {!connected ? (
        <>
          <p className="empty">Si tus aparatos son Meross, basta con tu cuenta. Los de otras marcas entran por Home Assistant.</p>
          <div className="chips">
            <Link className="button" href="/settings#meross">
              Conectar mi casa
            </Link>
          </div>
        </>
      ) : (
        <>
          {[wrong, ...(house?.failures ?? [])].filter(Boolean).map((failure) => (
            <p key={failure} className="error" role="alert">
              {failure}
            </p>
          ))}
          {!house && !wrong && <p aria-busy="true">Preguntando a tus aparatos…</p>}
          {house && !house.devices.length && !house.failures.length && <p className="empty">Tu cuenta no tiene ningún aparato todavía.</p>}
          {house && house.devices.length > 0 && (
            <ul className="failures" aria-label="Tus aparatos">
              {house.devices.map((thing) => {
                const { entityId, name, can, state, offAt } = thing;
                const how = [howIs(thing), offAt && `${agree(name, 'se apaga solo')} a las ${clock(offAt)}`].filter(Boolean).join(', ');
                const isBusy = busy === entityId;
                return (
                  <li key={entityId} aria-busy={isBusy}>
                    {can.includes('turn_off') ? (
                      <label className="switch">
                        <span className="auto__name">
                          {name}
                          <small>{how}</small>
                        </span>
                        <input
                          type="checkbox"
                          role="switch"
                          checked={!['off', 'unknown', 'unavailable', 'standby', 'docked'].includes(state)}
                          disabled={isBusy || state === 'unavailable'}
                          onChange={(event) => void tell(thing, { action: event.target.checked ? 'turn_on' : 'turn_off' })}
                        />
                      </label>
                    ) : (
                      <span className="auto__name">
                        {name}
                        <small>{how}</small>
                      </span>
                    )}
                    <Controls thing={thing} busy={isBusy} tell={(order) => void tell(thing, order)} />
                  </li>
                );
              })}
            </ul>
          )}
          {(house || wrong) && (
            <button type="button" className="chip" onClick={() => void look()}>
              Mirar otra vez
            </button>
          )}
        </>
      )}
    </Topic>
  );
}
