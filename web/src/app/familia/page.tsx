'use client';

import { useState } from 'react';

/**
 * Family guests: with the code the owner gave them, the menu and the shopping
 * list, and adding to it. Nothing else of the owner's is on this page or behind it.
 */
interface GuestData {
  guest: string;
  menu: Array<{ day: string; meals: string[] }>;
  shopping: string[];
  added?: string;
}

export default function FamiliaPage() {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [data, setData] = useState<GuestData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const call = async (what: 'ver' | 'apuntar') => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/familia', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: code.trim(), do: what, ...(what === 'apuntar' ? { name: name.trim() } : {}) }),
      });
      const body = (await response.json().catch(() => null)) as (GuestData & { message?: string }) | null;
      if (!response.ok || !body) throw new Error(body?.message ?? 'Ese código no vale o el acceso está apagado.');
      setData(body);
      if (what === 'apuntar') setName('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No ha podido ser. Prueba otra vez.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page" style={{ maxWidth: 640, margin: '0 auto', padding: '1.5rem 1rem' }}>
      <h1>Menú y compra</h1>
      <p>Con el código que te dieron ves el menú y apuntas en la compra. Nada más.</p>
      <p>
        <input aria-label="Tu código" placeholder="Tu código" value={code} onChange={(event) => setCode(event.target.value)} autoComplete="off" />{' '}
        <button type="button" className="chip" disabled={busy || !code.trim()} onClick={() => void call('ver')}>
          Entrar
        </button>
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {data ? (
        <>
          <h2>Hola, {data.guest}</h2>
          <h3>El menú</h3>
          {data.menu.length ? (
            <ul>
              {data.menu.map((day) => (
                <li key={day.day}>
                  <strong>{day.day}</strong>: {day.meals.join(' · ')}
                </li>
              ))}
            </ul>
          ) : (
            <p>Todavía no hay menú apuntado.</p>
          )}
          <h3>La compra</h3>
          {data.shopping.length ? (
            <ul>
              {data.shopping.map((item, index) => (
                <li key={`${item}-${index}`}>{item}</li>
              ))}
            </ul>
          ) : (
            <p>Nada pendiente.</p>
          )}
          <p>
            <input aria-label="Qué apunto en la compra" placeholder="Qué falta: leche, pan…" value={name} onChange={(event) => setName(event.target.value)} />{' '}
            <button type="button" className="chip" disabled={busy || !name.trim()} onClick={() => void call('apuntar')}>
              Apuntar en la compra
            </button>
          </p>
          {data.added ? <p>Apuntado: {data.added}.</p> : null}
        </>
      ) : null}
    </main>
  );
}
