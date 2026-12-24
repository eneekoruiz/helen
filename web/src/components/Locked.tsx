'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';

import { api } from '@/lib/client/api';
import { showFace } from '@/lib/client/faces';
import type { LockedWhy } from '@/lib/contract';

import { useData } from './HelenProvider';
import Stage from './Stage';

const SAYS: Record<LockedWhy, { title: string; text: string; button: string }> = {
  cara: { title: 'Está cerrada', text: 'Se abre con tu cara, tu huella o el código de este dispositivo.', button: 'Abrir' },
  todo: { title: 'Lo cerraste todo', text: 'No contestan ni la web, ni Telegram, ni el Echo, ni Siri, ni tus ordenadores. Tus datos siguen como estaban.', button: 'Volver a abrirla' },
  llave: { title: 'Falta la llave', text: 'Tus datos están cifrados y este servidor ha perdido la llave. Escribe el código de recuperación que guardaste al cifrarlos.', button: 'Abrir con el código' },
};

/** He is signed in and still sees nothing of his. */
export default function Locked({ why }: { why: LockedWhy }) {
  const { look, signOut } = useData();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { title, text, button } = SAYS[why];

  const open = useCallback(
    async (code?: string) => {
      setBusy(true);
      setError('');
      try {
        if (why === 'cara') await showFace();
        else await api('/api/access', why === 'todo' ? { do: 'reabrir' } : { do: 'recuperar', code: code ?? '' });
        await look();
      } catch (reason) {
        // Leaving the page while it asks is not a mistake of his.
        if (document.visibilityState === 'visible') setError(reason instanceof Error ? reason.message : 'No se ha podido abrir. Prueba otra vez.');
      } finally {
        setBusy(false);
      }
    },
    [why, look],
  );

  // It asks as soon as he looks at it, and again when he comes back. The browsers that want a tap first have the button.
  useEffect(() => {
    if (why !== 'cara') return;
    let left = 0;
    const ask = () => void open().then(() => setError(''));
    const back = () => {
      if (document.visibilityState === 'hidden') left = Date.now();
      else if (Date.now() - left > 3000) ask();
    };
    if (document.visibilityState === 'visible') ask();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [why, open]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void open(String(new FormData(event.currentTarget).get('code') ?? ''));
  };

  return (
    <div className="home">
      <div className="stage">
        <Stage />
      </div>
      <div className="paper">
        <form className="login" onSubmit={submit}>
          <h1>{title}</h1>
          <p>{text}</p>
          {why === 'llave' && (
            <label className="field">
              Código de recuperación
              <input name="code" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" required />
            </label>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="button button--main" disabled={busy}>
            {busy ? 'Abriendo…' : button}
          </button>
          <p>
            {why === 'cara' && '¿Aquí no puedes? Sal y entra con tu contraseña. '}
            <button type="button" className="link" onClick={() => void signOut()}>
              Salir
            </button>
          </p>
        </form>
      </div>
    </div>
  );
}
