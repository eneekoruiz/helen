'use client';

import { useCallback, useEffect, useState } from 'react';

import { Trash } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import { api } from '@/lib/client/api';
import { addFace, canRecognise } from '@/lib/client/faces';
import { lock } from '@/lib/client/vault';
import type { AccessInfo, AccessRequest } from '@/lib/contract';
import { ago } from '@/lib/dates';

import { Connection, CopyLine } from './Connection';
import { useData } from './HelenProvider';

const MINUTES = [1, 5, 15, 60, 480];
const said = (minutes: number) => (minutes < 60 ? `${minutes} min` : minutes === 60 ? '1 hora' : `${minutes / 60} horas`);

/** Who can open her, what is read by whoever takes his data, and how to close it all. */
export default function Security() {
  const { state, look } = useData();
  const now = useNow();
  const [info, setInfo] = useState<AccessInfo | null>(null);
  const [can, setCan] = useState(false);
  const [busy, setBusy] = useState(false);
  /** The recovery code, while it is on screen. It is not kept anywhere. */
  const [code, setCode] = useState('');
  const [sure, setSure] = useState<'' | 'cerrar_todo' | 'descifrar'>('');

  useEffect(() => {
    void api<AccessInfo>('/api/access').then(setInfo, () => undefined);
    void canRecognise().then(setCan);
  }, []);

  const run = useCallback(
    async (work: () => Promise<Partial<AccessInfo> & { code?: string; out?: true }>): Promise<boolean> => {
      setBusy(true);
      try {
        const { code: made, out, ...next } = await work();
        if (made) setCode(made);
        if (next.places) setInfo(next as AccessInfo);
        // The page has to know whether she asks for his face, and that he is out.
        if (out || next.faces) await look();
        return true;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'No se ha podido. Prueba otra vez.');
        return false;
      } finally {
        setBusy(false);
        setSure('');
      }
    },
    [look],
  );
  const ask = (request: AccessRequest) => run(() => api('/api/access', request));
  const twice = (what: 'cerrar_todo' | 'descifrar') => (sure === what ? void ask({ do: what }) : setSure(what));
  const keep = async () => {
    const vault = state!.vault!;
    const packet = await lock({ what: 'código', service: 'Helen: código de recuperación', user: '', password: code, note: '' }, vault.key);
    await api('/api/vault', { card: 'recuperacion', since: vault.since, ...packet });
    toast('Va cifrado camino de tu gestor. Ábrelo para recogerlo.');
    return {};
  };

  if (!info) return null;
  const { faces, after, places, sealed } = info;
  return (
    <section>
      <h2>Seguridad</h2>
      <Connection name="Abrirla con tu cara" on={faces.length > 0} state={faces.length ? `Se cierra a los ${said(after)}` : 'Sin poner'}>
        <p>Para que nadie la lea si coge tu móvil abierto. Se cierra sola cuando llevas un rato sin tocarla y se abre con tu cara, tu huella o el código del dispositivo.</p>
        {faces.length > 0 && (
          <>
            <ul className="plain">
              {faces.map((face) => (
                <li key={face.id}>
                  <span>{face.name}</span>
                  <span className="plain__side">puesta {ago(face.at, now)}</span>
                  <button type="button" className="icon" aria-label={`Quitar la de ${face.name}`} onClick={() => void ask({ do: 'quitar', id: face.id })}>
                    <Trash aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <label className="field">
              Cerrarla sin usarla durante
              <select value={after} onChange={(event) => void ask({ do: 'minutos', after: Number(event.target.value) })}>
                {[...new Set([...MINUTES, after])]
                  .sort((a, b) => a - b)
                  .map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {said(minutes)}
                    </option>
                  ))}
              </select>
            </label>
          </>
        )}
        {can ? (
          <button type="button" className="button" disabled={busy} onClick={() => void run(addFace)}>
            {faces.length ? 'Añadir la de este dispositivo' : 'Poner mi cara o mi huella'}
          </button>
        ) : (
          <p>Este dispositivo no tiene cara, huella ni código con los que reconocerte.</p>
        )}
        <p>En tus otros dispositivos también la pedirá: pon ahí la suya o entra con la contraseña.</p>
      </Connection>
      <Connection name="Datos cifrados" on={Boolean(sealed)} state={sealed ? `Desde ${ago(sealed, now)}` : 'Sin cifrar'}>
        {code ? (
          <>
            <p>
              <strong>Tu código de recuperación.</strong> Solo se enseña ahora. Si algún día cambia la clave del servidor, es lo único que abre tus datos: guárdalo fuera de Helen.
            </p>
            <CopyLine text={code} />
            <div className="chips">
              {state?.vault && (
                <button type="button" className="button button--main" disabled={busy} onClick={() => void run(keep)}>
                  Guardarlo en mi gestor
                </button>
              )}
              <button type="button" className="button" onClick={() => setCode('')}>
                Ya lo tengo
              </button>
            </div>
          </>
        ) : sealed ? (
          <>
            <p>La conversación, lo que sé de ti, tus cuentas, tus contactos y todo lo que apunto está cifrado en tu base de datos. Quien se lleve una copia no lee nada.</p>
            <div className="chips">
              <button type="button" className="button" disabled={busy} onClick={() => void ask({ do: 'otro_codigo' })}>
                Crear otro código
              </button>
              <button type="button" className="button button--danger" disabled={busy} onClick={() => twice('descifrar')}>
                {sure === 'descifrar' ? 'Sí, dejarlos sin cifrar' : 'Dejar de cifrar'}
              </button>
            </div>
          </>
        ) : (
          <>
            <p>Cifra en tu base de datos la conversación, lo que sé de ti, tus cuentas, tus contactos y todo lo que apunto: quien se lleve una copia no lee nada. Las tareas, el peso y el ánimo se quedan como están, porque la app de Recordatorios los tiene que leer.</p>
            <button type="button" className="button" disabled={busy} onClick={() => void ask({ do: 'cifrar' })}>
              {busy ? 'Cifrando…' : 'Cifrar mis datos'}
            </button>
          </>
        )}
      </Connection>
      <Connection name="Dónde está abierta" on state={places.length === 1 ? 'Solo aquí' : `En ${places.length} sitios`}>
        <p>Cuando alguien entra con tu contraseña te aviso, y desde el aviso lo cierras todo con un toque.</p>
        <ul className="plain">
          {places.map((place) => (
            <li key={place.id}>
              <span className="plain__two">
                {place.name}
                <small>{place.here ? 'Este' : `Usado ${ago(place.seen, now)}`}</small>
              </span>
              {!place.here && (
                <button type="button" className="button" disabled={busy} onClick={() => void ask({ do: 'cerrar', id: place.id })}>
                  Cerrar
                </button>
              )}
            </li>
          ))}
        </ul>
        {places.length > 1 && (
          <button type="button" className="button" disabled={busy} onClick={() => void ask({ do: 'cerrar_las_demas' })}>
            Cerrar todas menos esta
          </button>
        )}
      </Connection>
      <p>Si pierdes el móvil o algo te huele mal, dile «bloquéalo todo» o dale aquí. Deja de contestar en todas partes, también tus ordenadores, y solo la abres tú con tu contraseña.</p>
      <div className="chips">
        <button type="button" className="button button--danger" disabled={busy} onClick={() => twice('cerrar_todo')}>
          {sure === 'cerrar_todo' ? 'Sí, ciérralo todo ya' : 'Cerrarlo todo'}
        </button>
      </div>
    </section>
  );
}
