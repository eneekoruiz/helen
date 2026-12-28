'use client';

import { useCallback, useEffect, useState } from 'react';

import { Trash } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import { api } from '@/lib/client/api';
import { ago, when } from '@/lib/dates';
import { MAY, scopesOf } from '@/lib/permisosIA';

import { CopyButton, CopyLine } from './Connection';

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

const THEN = 'Cuando esté conectada, empieza por la herramienta «estado» y sigue lo que te dice. Lo que Helen te conteste como «needs_approval» no está hecho: espera a que yo lo apruebe en ella.';
/** Ready to paste. There is no key in it, because there is none: she opens the page and he taps «Permitir». */
const words = (address: string) => `Quiero que uses a Helen, mi asistente. Añádela como conector personalizado:
- Es un servidor MCP remoto, en ${address}
- Tipo: Streamable HTTP
- Acceso: OAuth. No hay ninguna clave: ábreme la página de Helen y yo toco «Permitir».

${THEN}`;
/** For the one that only knows about keys. The key never goes in it. */
const wordsWithKey = (address: string) => `Quiero que uses a Helen, mi asistente. Añádela como conector MCP personalizado:
- Dirección: ${address}
- Tipo: Streamable HTTP
- Autenticación: cabecera Authorization, con Bearer y la clave

Pídeme la clave en tu casilla segura, nunca en el chat. ${THEN}`;

/** What it may do besides looking: the same switches wherever he gives permission. */
export function Permissions({ may, onChange }: { may: ReadonlySet<string>; onChange(may: Set<string>): void }) {
  return (
    <ul className="plain">
      {MAY.map(({ id, name, does }) => (
        <li key={id} className="switch">
          <span className="plain__two">
            {name}
            <small>{does}</small>
          </span>
          <input type="checkbox" role="switch" aria-label={name} checked={may.has(id)} onChange={({ target }) => onChange(new Set(target.checked ? [...may, id] : [...may].filter((one) => one !== id)))} />
        </li>
      ))}
    </ul>
  );
}
export const TICKED: ReadonlySet<string> = new Set(MAY.filter(({ on }) => on).map(({ id }) => id));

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

/** Muse, or any other assistant that speaks MCP. It comes for his permission by itself; he says what it may do, and can take it back. */
export function MuseLink({ origin }: { origin: string }) {
  const { keys, make, revoke } = useKeys();
  const mine = keys.filter(({ person }) => !person);
  const address = `${origin}/api/mcp`;
  return (
    <>
      <p>Usa a Helen como si fuera una herramienta suya: mira tus cosas, apunta y ve cómo van tus IA. Lo que manda, gasta o borra algo espera tu sí aquí.</p>
      <List keys={mine} revoke={revoke} />
      <p>Pégale este mensaje a Muse. Te abrirá Helen: elige qué puede hacer y toca «Permitir».</p>
      <CopyButton text={words(address)}>Copiar el mensaje para Muse</CopyButton>
      <details className="fold">
        <summary>Claude, ChatGPT u otra IA</summary>
        <p>Añade un conector personalizado con esta dirección. El resto es igual: se abre Helen y tocas «Permitir».</p>
        <CopyLine text={address} />
      </details>
      <details className="fold">
        <summary>Me pide una clave</summary>
        <ByKey address={address} make={make} />
      </details>
    </>
  );
}

function ByKey({ address, make }: { address: string; make(body: object): Promise<string> }) {
  const [may, setMay] = useState(TICKED);
  const [fresh, setFresh] = useState('');
  if (!fresh)
    return (
      <>
        <h3>Qué puede hacer, además de mirar</h3>
        <Permissions may={may} onChange={setMay} />
        <button type="button" className="button" onClick={() => void make({ name: 'Muse', agent: { scopes: scopesOf(may), expiresDays: 90, dailyBudget: 50 } }).then(setFresh)}>
          Crear la clave
        </button>
        <p className="empty">La renueva sola antes de que caduque. Si la quitas de la lista deja de valer al momento.</p>
      </>
    );
  return (
    <ol>
      <li>
        Pega esto en su chat:
        <CopyLine text={wordsWithKey(address)} />
      </li>
      <li>
        Cuando te pida la clave en su casilla segura, pega esta. Solo se enseña ahora, y nunca va en un chat:
        <CopyLine text={`Bearer ${fresh}`} />
      </li>
      <li>Pregúntale «¿qué tal está todo en Helen?». Si te contesta, ya está.</li>
    </ol>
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
