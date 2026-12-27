'use client';

import { useState, type FormEvent } from 'react';

import { toast } from 'sonner';

import { api } from '@/lib/client/api';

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
      <p>
        Pega aquí las dos claves del cliente «Aplicación web» de tu proyecto de Google. Su dirección de vuelta es <code>{origin}/api/google/callback</code>. Se guardan cifradas.
      </p>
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
