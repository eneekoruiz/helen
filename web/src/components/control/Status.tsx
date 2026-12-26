'use client';

import { useEffect, useState } from 'react';

import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { ActionRequest, BackupMeta, HelenState, RelevoPackage, RelevoState, StatusLine } from '@/lib/contract';
import { ago } from '@/lib/dates';

import { useData } from '../HelenProvider';


const HOW: Record<StatusLine['how'], string> = { bien: 'Bien', mal: 'Mal', apagado: 'Apagado', sin_datos: 'Sin datos' };
const size = (bytes: number): string =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

/** How she is, the whole export to keep outside, and the copies she keeps by herself. */
export default function Status({ state }: { state: HelenState }) {
  const { act, refresh } = useData();
  const now = useNow();
  const { status = [], backups: kept = [] } = state;
  const [backups, setBackups] = useState<BackupMeta[]>(kept);
  const [sure, setSure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [relevo, setRelevo] = useState<RelevoState | undefined>(state.relevo);
  const [folderId, setFolderId] = useState(state.relevo?.folderId ?? '');
  const [packages, setPackages] = useState<RelevoPackage[]>([]);
  useEffect(() => setRelevo(state.relevo), [state.relevo]);

  const sendRelevo = async (
    request: Extract<ActionRequest, { action: 'relevo' }>,
    done: string,
  ) => {
    setBusy(true);
    try {
      const answer = await act(request);
      if (answer?.relevo) setRelevo(answer.relevo);
      if (answer?.relevoPackages) setPackages(answer.relevoPackages);
      if (answer) toast(done);
    } finally {
      setBusy(false);
      setSure(null);
    }
  };
  useEffect(() => setBackups(kept), [kept]);

  const send = async (request: { action: 'backup'; do: 'hacer' | 'restaurar'; id?: string }, done: string) => {
    setBusy(true);
    try {
      const answer = await act(request);
      if (answer?.backups) setBackups(answer.backups);
      else await refresh();
      if (answer) toast(done);
    } finally {
      setBusy(false);
      setSure(null);
    }
  };

  return (
    <section>
      {status.length ? (
        <ul className="failures" aria-label="Cómo está todo">
          {status.map((line) => (
            <li key={line.id}>
              <p>
                <strong>{line.label}</strong> · <strong data-status={line.how}>{HOW[line.how]}</strong>
                {line.since ? <small> · desde {ago(line.since, now)}</small> : null}
              </p>
              <p className="empty">{line.detail}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Todavía no sé cómo estoy: recarga en un momento.</p>
      )}

      <h3>Copias y exportación</h3>
      <p className="empty">
        La exportación es todo lo tuyo en un archivo, sin credenciales ni sesiones: guárdala fuera, porque es la copia que sobrevive si pierdes la cuenta. Las copias de abajo viven en
        Recordatorios y se hacen solas cada día; guardan las tres últimas.
      </p>
      <div className="chips">
        <a className="chip" href="/api/export" download>
          Descargar exportación completa
        </a>
        <button type="button" className="chip" disabled={busy} onClick={() => void send({ action: 'backup', do: 'hacer' }, 'Copia hecha')}>
          Hacer copia ahora
        </button>
      </div>
      {backups.length ? (
        <ul className="failures" aria-label="Copias guardadas">
          {backups.map((copy) => (
            <li key={copy.id}>
              <p>
                Copia {copy.why === 'manual' ? 'manual' : 'automática'} · {ago(copy.at, now)} · {size(copy.bytes)}
              </p>
              <div className="failures__tools">
                <button
                  type="button"
                  className={sure === copy.id ? 'chip chip--danger' : 'chip'}
                  disabled={busy}
                  onClick={() => (sure === copy.id ? void send({ action: 'backup', do: 'restaurar', id: copy.id }, 'Copia restaurada') : setSure(copy.id))}
                >
                  {sure === copy.id ? 'Toca otra vez para restaurar' : 'Restaurar'}
                </button>
                {sure === copy.id && <small>Repone lo de la copia encima de lo de ahora. Lo nuevo que no esté en la copia no se borra.</small>}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Todavía no hay ninguna copia. La primera se hace sola, o toca «Hacer copia ahora».</p>
      )}

      <h3>Relevo entre ordenadores</h3>
      <p className="empty">
        Tu carpeta privada de Drive «Relevo tu Helen» como buzón: sube un paquete con tu configuración y estado, sin secretos, y restáuralo en un ordenador nuevo. El código va por
        GitHub y las claves nunca van en el paquete.
        {relevo?.configured
          ? ` Configurada${relevo.source === 'entorno' ? ' por el entorno' : ''}${relevo.drive ? '' : ', pero Google no está conectado'}.`
          : ' Ahora está apagado: pega el ID de la carpeta para encenderlo.'}
      </p>
      <div className="chips">
        <input
          aria-label="ID de la carpeta de relevo de Drive"
          placeholder="ID de la carpeta (después de /folders/)"
          value={folderId}
          onChange={(event) => setFolderId(event.target.value)}
        />
        <button type="button" className="chip" disabled={busy} onClick={() => void sendRelevo({ action: 'relevo', do: 'configurar', folderId }, folderId.trim() ? 'Carpeta de relevo guardada' : 'Relevo apagado')}>
          Guardar carpeta
        </button>
        <button type="button" className="chip" disabled={busy || !relevo?.configured} onClick={() => void sendRelevo({ action: 'relevo', do: 'exportar' }, 'Paquete de relevo subido')}>
          Subir paquete de relevo
        </button>
        <button type="button" className="chip" disabled={busy || !relevo?.configured} onClick={() => void sendRelevo({ action: 'relevo', do: 'listar' }, 'Paquetes de relevo')}>
          Ver paquetes
        </button>
      </div>
      {packages.length ? (
        <ul className="failures" aria-label="Paquetes de relevo">
          {packages.map((pack) => (
            <li key={pack.id}>
              <p>
                {pack.name} · {ago(pack.at, now)} · {size(pack.bytes)}
              </p>
              <div className="failures__tools">
                <button
                  type="button"
                  className={sure === pack.id ? 'chip chip--danger' : 'chip'}
                  disabled={busy}
                  onClick={() =>
                    sure === pack.id
                      ? void sendRelevo({ action: 'relevo', do: 'importar', id: pack.id, confirm: true }, 'Relevo restaurado')
                      : setSure(pack.id)
                  }
                >
                  {sure === pack.id ? 'Toca otra vez para restaurar el relevo' : 'Restaurar relevo'}
                </button>
                {sure === pack.id && <small>Repone la configuración y el estado del paquete encima de lo de ahora, sin tocar tus claves. Lo nuevo que no esté en el paquete no se borra.</small>}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
