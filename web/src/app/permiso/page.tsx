'use client';

import { useEffect, useState } from 'react';

import { ShieldCheck } from 'lucide-react';

import { Permissions, TICKED } from '@/components/AgentKeys';
import { useData } from '@/components/HelenProvider';
import { api } from '@/lib/client/api';

interface Asking {
  name: string;
  host: string;
  /** A program in this same computer. */
  here: boolean;
}

/** Another assistant has brought him here to be let in. Nothing is given until he taps, and he sees who it is and where it goes back to. */
export default function Permission() {
  const { session } = useData();
  const signedIn = Boolean(session?.signedIn && !session.locked);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [wrong, setWrong] = useState('');
  const [busy, setBusy] = useState(false);
  const [may, setMay] = useState(TICKED);
  const said = (error: unknown) => setWrong(error instanceof Error ? error.message : 'No se ha podido. Prueba otra vez.');
  useEffect(() => {
    if (signedIn) void api<Asking>(`/api/oauth/authorize${window.location.search}`).then(setAsking, said);
  }, [signedIn]);
  const answer = async (yes: boolean) => {
    setBusy(true);
    try {
      const { to } = await api<{ to: string }>('/api/oauth/authorize', { ask: Object.fromEntries(new URLSearchParams(window.location.search)), ...(yes ? { may: [...may] } : {}) });
      window.location.assign(to);
    } catch (error) {
      said(error);
      setBusy(false);
    }
  };
  if (session?.demo) return <p className="page empty">En el modo de prueba no se conecta nada. Entra con tu cuenta.</p>;
  if (wrong)
    return (
      <div className="page permit">
        <h1>No se ha conectado nada</h1>
        <p role="alert">{wrong}</p>
        <a className="button" href="/">
          Ir a Helen
        </a>
      </div>
    );
  if (!asking) return <div className="page page--wait" aria-busy="true" />;
  return (
    <div className="page permit">
      <ShieldCheck className="permit__mark" aria-hidden="true" />
      <h1>{asking.name} quiere usar a Helen</h1>
      <p>
        Podrá mirar tus cosas. Lo que mande, gaste o borre algo esperará tu sí aquí. Al terminar vuelves a <strong>{asking.here ? 'un programa de este ordenador' : asking.host}</strong>: si no lo has pedido tú, di que no.
      </p>
      <h2>Qué más puede hacer</h2>
      <Permissions may={may} onChange={setMay} />
      <div className="permit__answers">
        <button type="button" className="button button--main" disabled={busy} onClick={() => void answer(true)}>
          Permitir
        </button>
        <button type="button" className="button" disabled={busy} onClick={() => void answer(false)}>
          No
        </button>
      </div>
      <p className="empty">Se lo quitas cuando quieras en Ajustes, en Conexiones.</p>
    </div>
  );
}
