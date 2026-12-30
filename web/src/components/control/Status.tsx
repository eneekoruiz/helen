'use client';

import { useEffect, useState } from 'react';

import { Download } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { ActionRequest, BackupMeta, HelenState, RelevoPackage, RelevoState, StatusLine } from '@/lib/contract';
import { ago } from '@/lib/dates';

import { useData } from '../HelenProvider';

const HOW: Record<StatusLine['how'], string> = { bien: 'Bien', mal: 'Mal', apagado: 'Apagado', sin_datos: 'Sin datos' };
const size = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`);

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

  const sendRelevo = async (request: Extract<ActionRequest, { action: 'relevo' }>, done: string) => {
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

  const restore = (id: string, again: string, run: () => void) => (
    <>
      <button type="button" className={sure === id ? 'chip chip--danger' : 'chip'} disabled={busy} onClick={() => (sure === id ? run() : setSure(id))}>
        {sure === id ? again : 'Restaurar'}
      </button>
      {sure === id && <small>Pone lo de la copia encima de lo de ahora. Lo nuevo no se borra.</small>}
    </>
  );

  return (
    <>
      <section>
        <h2>Cómo está todo</h2>
        {status.length ? (
          <ul className="plain" aria-label="Cómo está todo">
            {status.map((line) => (
              <li key={line.id}>
                <span className="plain__two">
                  {line.label}
                  <small>
                    {line.detail}
                    {line.since ? ` Desde ${ago(line.since, now)}.` : ''}
                  </small>
                </span>
                <span className="plain__side" data-status={line.how}>
                  {HOW[line.how]}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">Todavía lo estoy mirando.</p>
        )}
      </section>

      <section>
        <h2>Copias</h2>
        <p className="empty">Hago una cada día y guardo las tres últimas. Descárgate todo de vez en cuando: es lo que te queda si pierdes la cuenta.</p>
        <div className="chips">
          <a className="chip" href="/api/export" download>
            <Download aria-hidden="true" /> Descargar todo
          </a>
          <button type="button" className="chip" disabled={busy} onClick={() => void send({ action: 'backup', do: 'hacer' }, 'Copia hecha')}>
            Hacer copia ahora
          </button>
        </div>
        {backups.length > 0 && (
          <ul className="failures" aria-label="Copias guardadas">
            {backups.map((copy) => (
              <li key={copy.id}>
                <p>
                  {copy.why === 'manual' ? 'La que pediste' : 'La del día'}
                  {copy.partial ? ', sin tus tareas' : ''}
                  <small>
                    {ago(copy.at, now)}, {size(copy.bytes)}
                  </small>
                </p>
                <div className="failures__tools">{restore(copy.id, 'Toca otra vez para restaurar', () => void send({ action: 'backup', do: 'restaurar', id: copy.id }, 'Copia restaurada'))}</div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2>Cambiar de ordenador</h2>
        <p className="empty">
          Dejo tu configuración en una carpeta tuya de Drive y la recojo en el ordenador nuevo. Sin contraseñas.
          {relevo?.configured && !relevo.drive ? ' Falta conectar Google.' : ''}
        </p>
        <div className="form">
          <input aria-label="ID de la carpeta de relevo de Drive" placeholder="Lo que va detrás de /folders/" value={folderId} onChange={(event) => setFolderId(event.target.value)} />
          <button
            type="button"
            className="chip"
            disabled={busy}
            onClick={() => void sendRelevo({ action: 'relevo', do: 'configurar', folderId }, folderId.trim() ? 'Carpeta guardada' : 'Carpeta quitada')}
          >
            Guardar carpeta
          </button>
        </div>
        {relevo?.configured && (
          <div className="chips">
            <button type="button" className="chip" disabled={busy} onClick={() => void sendRelevo({ action: 'relevo', do: 'exportar' }, 'Subido a tu carpeta')}>
              Subirlo ahora
            </button>
            <button type="button" className="chip" disabled={busy} onClick={() => void sendRelevo({ action: 'relevo', do: 'listar' }, 'Esto es lo que hay')}>
              Ver lo que hay
            </button>
          </div>
        )}
        {packages.length > 0 && (
          <ul className="failures" aria-label="Paquetes de relevo">
            {packages.map((pack) => (
              <li key={pack.id}>
                <p>
                  {pack.name}
                  <small>
                    {ago(pack.at, now)}, {size(pack.bytes)}
                  </small>
                </p>
                <div className="failures__tools">
                  {restore(pack.id, 'Toca otra vez para restaurarlo', () => void sendRelevo({ action: 'relevo', do: 'importar', id: pack.id, confirm: true }, 'Restaurado'))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
