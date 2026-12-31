'use client';

import { useState, type FormEvent } from 'react';

import { useData } from './HelenProvider';
import Stage from './Stage';

export default function Login() {
  const { signIn } = useData();
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const code = String(form.get('code') ?? '').trim();
      if ((await signIn(String(form.get('email')).trim(), String(form.get('password')), code || undefined)) === 'code') setNeedsCode(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se ha podido entrar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="home">
      <div className="stage">
        <Stage />
      </div>
      <div className="paper">
        <form className="login" onSubmit={(event) => void submit(event)}>
          <h1>Despierta a Helen</h1>
          <p>Entra con tu cuenta de Helen. Recordatorios es solo una integración para tus tareas: aunque no responda, esta puerta es suya.</p>
          <label className="field">
            Correo
            <input name="email" type="email" autoComplete="username" inputMode="email" required />
          </label>
          <label className="field">
            Contraseña
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          {needsCode && (
            <label className="field">
              Código de verificación
              <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,8}" autoFocus required />
            </label>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="button button--main" disabled={busy}>
            {busy ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
      </div>
    </div>
  );
}
