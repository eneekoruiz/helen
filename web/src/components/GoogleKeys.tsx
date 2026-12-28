'use client';

import { useState, type FormEvent } from 'react';

import { toast } from 'sonner';

import { api } from '@/lib/client/api';

import { CopyLine } from './Connection';

const APIS = 'https://console.cloud.google.com/flows/enableapi?apiid=gmail.googleapis.com,calendar-json.googleapis.com,drive.googleapis.com,sheets.googleapis.com,people.googleapis.com';

/** Where he pastes the two keys of his Google project. They go straight to the server, which seals them. */
export default function GoogleKeys({ origin }: { origin: string }) {
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setWrong('');
    try {
      await api('/api/google', { id: data.get('id'), secret: data.get('secret') });
      toast.success('Claves guardadas. Ahora conecta tu cuenta.');
      window.location.assign('/api/google/connect');
    } catch (error) {
      setWrong(error instanceof Error ? error.message : 'No se han podido guardar.');
      setBusy(false);
    }
  };
  return (
    <form className="gkeys" onSubmit={(event) => void save(event)}>
      <p>Se hace una vez, en tu cuenta de Google. Quien use Helen solo verá el botón «Conectar Google».</p>
      <ol>
        <li>
          <a className="link" href={APIS} target="_blank" rel="noreferrer">
            Activa Gmail, Calendar, Drive, Hojas y Contactos
          </a>
          . Si no tienes proyecto, ahí mismo lo creas.
        </li>
        <li>
          <a className="link" href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer">
            Ponle nombre a la app
          </a>
          , con público «Externo», esta web y su página <code>/privacidad</code>, y publícala.
        </li>
        <li>
          <a className="link" href="https://console.cloud.google.com/auth/clients/create" target="_blank" rel="noreferrer">
            Crea un cliente «Aplicación web»
          </a>{' '}
          con esta dirección de vuelta:
          <CopyLine text={`${origin}/api/google/callback`} />
        </li>
        <li>Copia aquí las dos claves que te da. Se guardan cifradas.</li>
      </ol>
      <label className="field">
        ID de cliente
        <input name="id" required autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="…apps.googleusercontent.com" />
      </label>
      <label className="field">
        Secreto del cliente
        <input name="secret" type="password" required autoComplete="off" />
      </label>
      {wrong && (
        <p role="alert" className="gkeys__wrong">
          {wrong}
        </p>
      )}
      <button type="submit" className="button button--main" disabled={busy}>
        {busy ? 'Comprobando…' : 'Guardar y conectar'}
      </button>
    </form>
  );
}
