'use client';

import { useCallback, useEffect, useState } from 'react';

import { Trash } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import { api } from '@/lib/client/api';
import { ago, when } from '@/lib/dates';

import { CopyLine } from './Connection';

export interface Key {
  id: string;
  name: string;
  createdAt: string;
  kind?: 'device' | 'agent';
  scopes?: string[];
  person?: string;
  expiresAt?: string;
  revokedAt?: string;
  lastUsedAt?: string;
  service?: { expiresAt: string; revokedAt?: string };
  replacedBy?: string;
}

/** What he can give to Muse, in his words. The first one always goes, and with it the right to renew itself. */
const MAY: Array<{ id: string; name: string; does: string; scopes: string[]; on: boolean }> = [
  { id: 'hacer', name: 'Apuntar y cambiar', does: 'Tareas, compra, comidas, entrenos, cuentas. Todo sale en tu historial y se deshace.', scopes: ['reminders:write', 'tools:write', 'jobs:write', 'local:write', 'failures:write', 'tasks:create', 'ask'], on: true },
  { id: 'ia', name: 'Contestar a tus IA', does: 'Te propone la respuesta y sale solo con tu sí.', scopes: ['sessions:respond'], on: true },
  { id: 'pc', name: 'Usar tus ordenadores', does: 'Encender, volumen, música, avisos y buscarte un archivo. Apagar y capturar te lo pregunta.', scopes: ['devices:control'], on: true },
  { id: 'casa', name: 'Controlar la casa', does: 'Las luces, sin preguntar. La estufa y los enchufes, con tu sí y apagado automático.', scopes: ['home:control'], on: false },
  { id: 'galeria', name: 'Revisar tu galería', does: 'Encarga y lee el repaso de fotos. No borra ninguna.', scopes: ['gallery:review'], on: false },
];
const LOOKS = ['capabilities:read', 'tools:read', 'tasks:read', 'reminders:read', 'jobs:read', 'local:read', 'failures:read', 'home:read', 'sessions:monitor', 'keys:renew'];

/** Ready to paste. The key never goes in it. */
const words = (address: string) => `Quiero que uses a Helen, mi asistente. Añádela como conector MCP personalizado:
- Dirección: ${address}
- Tipo: Streamable HTTP
- Autenticación: cabecera Authorization, con Bearer y la clave

Pídeme la clave en tu casilla segura, nunca en el chat. Cuando esté conectada, empieza por la herramienta «estado» y sigue lo que te dice. Lo que Helen te conteste como «needs_approval» no está hecho: espera a que yo lo apruebe en ella.`;

function useKeys() {
  const [keys, setKeys] = useState<Key[]>([]);
  const load = useCallback(() => api<{ devices: Key[] }>('/api/devices').then((reply) => setKeys(reply.devices), () => setKeys([])), []);
  useEffect(() => {
    void load();
  }, [load]);
  const make = async (body: object): Promise<string> => {
    try {
      const { token } = await api<{ token: string }>('/api/devices', body);
      await load();
      return token;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se ha podido crear la clave.');
      return '';
    }
  };
  const revoke = async (id: string) => {
    await api('/api/devices', { id }, 'DELETE').catch(() => toast.error('No se ha podido quitar.'));
    await load();
  };
  return { keys: keys.filter(({ kind, revokedAt }) => kind === 'agent' && !revokedAt), make, revoke };
}

function List({ keys, revoke }: { keys: Key[]; revoke(id: string): Promise<void> }) {
  const now = useNow();
  if (!keys.length) return null;
  return (
    <ul className="plain">
      {keys.map(({ id, name, person, scopes = [], expiresAt, lastUsedAt, replacedBy }) => (
        <li key={id}>
          <span className="plain__two">
            {name}
            <small>
              {lastUsedAt ? `Vino ${ago(lastUsedAt, now)}` : 'Todavía no ha venido'}
              {expiresAt ? `. Caduca ${when(expiresAt, true, now)}` : ''}
              {replacedBy ? '. Ya tiene otra nueva' : ''}
            </small>
            {!person && <small>{['Mira tus cosas', ...MAY.filter((may) => may.scopes.some((scope) => scopes.includes(scope))).map((may) => may.name.toLowerCase())].join(', ')}</small>}
          </span>
          <button type="button" className="icon" aria-label={`Quitar la clave de ${name}`} onClick={() => void revoke(id)}>
            <Trash aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Muse, or any other agent that speaks MCP, uses Helen with a key of its own. He says what it may do, and can take it back. */
export function MuseLink({ origin }: { origin: string }) {
  const { keys, make, revoke } = useKeys();
  const [may, setMay] = useState(() => new Set(MAY.filter(({ on }) => on).map(({ id }) => id)));
  const [fresh, setFresh] = useState('');
  const create = async () => setFresh(await make({ name: 'Muse', agent: { scopes: [...LOOKS, ...MAY.filter(({ id }) => may.has(id)).flatMap(({ scopes }) => scopes)], expiresDays: 90, dailyBudget: 50 } }));
  const address = `${origin}/api/mcp`;
  return (
    <>
      <p>Muse usa a Helen como si fuera una herramienta suya: mira tus cosas, apunta, sabe si estás en casa y ve cómo van tus IA. Lo que manda, gasta o borra algo espera tu sí aquí.</p>
      <List keys={keys.filter(({ person }) => !person)} revoke={revoke} />
      {fresh ? (
        <ol>
          <li>
            Pega esto en el chat de Muse:
            <CopyLine text={words(address)} />
          </li>
          <li>
            Cuando te pida la clave en su casilla segura, pega esta. Solo se enseña ahora, y nunca va en un chat:
            <CopyLine text={`Bearer ${fresh}`} />
          </li>
          <li>Pregúntale «¿qué tal está todo en Helen?». Si te contesta, ya está.</li>
        </ol>
      ) : (
        <>
          <h3>Qué puede hacer, además de mirar</h3>
          <ul className="plain">
            {MAY.map(({ id, name, does }) => (
              <li key={id} className="switch">
                <span className="plain__two">
                  {name}
                  <small>{does}</small>
                </span>
                <input type="checkbox" role="switch" aria-label={name} checked={may.has(id)} onChange={({ target }) => setMay((old) => new Set(target.checked ? [...old, id] : [...old].filter((one) => one !== id)))} />
              </li>
            ))}
          </ul>
          <button type="button" className="button button--main" onClick={() => void create()}>
            {keys.some(({ person }) => !person) ? 'Crear otra conexión' : 'Conectar con Muse'}
          </button>
          <p className="empty">Muse renueva su clave sola antes de que caduque. Si la quitas de la lista deja de valer al momento.</p>
        </>
      )}
    </>
  );
}

/** One person asking him for cards, and nothing else. */
export function GuestKeys() {
  const { keys, make, revoke } = useKeys();
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState('');
  const create = async () => {
    const person = name.trim();
    setFresh(await make({ name: `Pedidos · ${person}`, agent: { scopes: ['finance:request'], person, expiresDays: 180, dailyBudget: 1 } }));
    setName('');
  };
  return (
    <>
      <p>Con su clave solo puede pedirte bajar tarjetas, avisar de un pago y ver sus pedidos. No ve nada más, y nada se apunta hasta que lo apruebas. Aquí verás cuándo caduca.</p>
      <List keys={keys.filter(({ person }) => person)} revoke={revoke} />
      {fresh ? (
        <>
          <p>Solo se enseña esta vez. Pásasela en privado, nunca en un grupo:</p>
          <CopyLine text={`Bearer ${fresh}`} />
          <button type="button" className="button" onClick={() => setFresh('')}>
            Crear otra
          </button>
        </>
      ) : (
        <>
          <label className="field">
            Nombre de la persona
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Como le apuntas en tus cuentas" maxLength={60} />
          </label>
          <button type="button" className="button" disabled={!name.trim()} onClick={() => void create()}>
            Crear su clave
          </button>
        </>
      )}
    </>
  );
}
