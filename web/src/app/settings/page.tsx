'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

import { Trash } from 'lucide-react';
import { toast } from 'sonner';

import { Connection, CopyLine } from '@/components/Connection';
import Contacts from '@/components/Contacts';
import FailureSettings from '@/components/FailureSettings';
import Nudges from '@/components/Nudges';
import Details from '@/components/Details';
import Quiet from '@/components/Quiet';
import GoogleKeys from '@/components/GoogleKeys';
import { useData, useTalk } from '@/components/HelenProvider';
import MailAccounts from '@/components/MailAccounts';
import Facts from '@/components/mano/Facts';
import MobileApp from '@/components/MobileApp';
import Security from '@/components/Security';
import Spots from '@/components/Spots';
import { useNow } from '@/hooks/useNow';
import { api } from '@/lib/client/api';
import { VAULT_APP, type BookState, type HelenState, type SessionInfo } from '@/lib/contract';
import { ago } from '@/lib/dates';
import { LiveSession } from '@/lib/live/session';

interface Key {
  id: string;
  name: string;
  createdAt: string;
  kind?: 'device' | 'agent';
  scopes?: string[];
  person?: string;
  expiresAt?: string;
  revokedAt?: string;
  service?: { expiresAt: string; revokedAt?: string };
  renewals?: number;
  confirmBy?: string;
  confirmedAt?: string;
  replacedBy?: string;
  graceUntil?: string;
}

const voicesChanged = (tick: () => void) => {
  if (!('speechSynthesis' in window)) return () => {};
  window.speechSynthesis.addEventListener('voiceschanged', tick);
  return () => window.speechSynthesis.removeEventListener('voiceschanged', tick);
};
const spanishVoices = () =>
  'speechSynthesis' in window
    ? window.speechSynthesis
        .getVoices()
        .filter((voice) => /^es\b/i.test(voice.lang))
        .map((voice) => voice.name)
        .join('\n')
    : '';

const SAMPLE = 'Hola, soy Helen. Así voy a sonar.';

function VoiceSettings({ live }: { live: boolean }) {
  const { voice, setVoice } = useTalk();
  const trying = useRef<LiveSession | null>(null);
  const [sounding, setSounding] = useState(false);
  useEffect(() => () => trying.current?.close(), []);
  const names = useSyncExternalStore(voicesChanged, spanishVoices, () => '').split('\n').filter(Boolean);
  const [rate, setRate] = useState(voice.rate);
  const test = () => {
    if (live && voice.natural) {
      const session = new LiveSession({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, only: SAMPLE });
      session.on('state', (state) => setSounding(state !== 'closed'));
      session.on('error', ({ message }) => toast.error(message));
      trying.current = session;
      return void session.start();
    }
    window.speechSynthesis.cancel();
    const sample = new SpeechSynthesisUtterance(SAMPLE);
    sample.lang = 'es-ES';
    sample.rate = rate;
    const chosen = window.speechSynthesis.getVoices().find((item) => item.name === voice.name);
    if (chosen) sample.voice = chosen;
    window.speechSynthesis.speak(sample);
  };
  return (
    <section>
      <h2>Voz</h2>
      <label className="switch">
        Que hable en voz alta
        <input type="checkbox" role="switch" checked={voice.on} onChange={(event) => setVoice({ on: event.target.checked })} />
      </label>
      {live && (
        <label className="switch">
          <span className="auto__name">
            Conversación natural
            <small>Voz de Gemini en directo: contesta al momento y puedes cortarla. Tiene un tope de minutos al día.</small>
          </span>
          <input type="checkbox" role="switch" checked={voice.natural} onChange={(event) => setVoice({ natural: event.target.checked })} />
        </label>
      )}
      {names.length > 0 && (
        <label className="field">
          Voz del dispositivo
          <select value={voice.name ?? ''} onChange={(event) => setVoice({ name: event.target.value || null })}>
            <option value="">La mejor de este dispositivo</option>
            {names.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        Velocidad
        <input type="range" min={0.8} max={1.5} step={0.05} value={rate} onChange={(event) => setRate(Number(event.target.value))} onPointerUp={() => setVoice({ rate })} onKeyUp={() => setVoice({ rate })} />
      </label>
      <button type="button" className="button" onClick={test} disabled={sounding}>
        {sounding ? 'Escúchala…' : 'Probar la voz'}
      </button>
    </section>
  );
}

/** A key for something that is not a browser: the Siri shortcut, a script. It is shown once. */
function SiriSetup({ origin }: { origin: string }) {
  const [keys, setKeys] = useState<Key[]>([]);
  const [fresh, setFresh] = useState('');
  const now = useNow();
  const load = () => api<{ devices: Key[] }>('/api/devices').then((reply) => setKeys(reply.devices), () => setKeys([]));
  useEffect(() => {
    void load();
  }, []);
  const create = async () => {
    try {
      setFresh((await api<{ token: string }>('/api/devices', { name: 'iPhone' })).token);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se ha podido crear la clave.');
    }
  };
  const revoke = async (id: string) => {
    await api('/api/devices', { id }, 'DELETE').catch(() => toast.error('No se ha podido quitar.'));
    await load();
  };
  return (
    <>
      <p>Con un atajo del iPhone dices «Oye Siri, Helen», le hablas y te contesta en voz alta, sin abrir nada.</p>
      {fresh ? (
        <>
          <h3>Para hablarle</h3>
          <ol>
            <li>En la app Atajos crea uno nuevo y llámalo Helen.</li>
            <li>Añade «Dictar texto», en español y que pare tras una pausa.</li>
            <li>
              Añade «Obtener contenido de URL» con esta dirección y método POST:
              <CopyLine text={`${origin}/api/ask`} />
            </li>
            <li>
              En Cabeceras pon Authorization con este valor. Solo se enseña esta vez:
              <CopyLine text={`Bearer ${fresh}`} />
            </li>
            <li>
              En Cuerpo elige JSON y añade dos textos: <code>text</code>, con el texto dictado, y <code>channel</code>, con <code>siri</code>.
            </li>
            <li>
              Añade «Obtener valor del diccionario» con la clave <code>speech</code> y, al final, «Leer texto».
            </li>
          </ol>
          <h3>Para compartirle fotos, PDF y enlaces</h3>
          <ol>
            <li>Crea otro atajo, llámalo «A Helen» y, en su información (la «i»), activa «Mostrar en la hoja para compartir».</li>
            <li>Añade «Solicitar entrada», de tipo texto, con la pregunta «¿Qué hago con esto?». La puedes dejar en blanco.</li>
            <li>Añade «Obtener contenido de URL» con la misma dirección, el método POST y la misma cabecera Authorization.</li>
            <li>
              En Cuerpo elige Formulario y añade tres campos: <code>text</code>, de texto, con la entrada solicitada; <code>link</code>, de texto, y <code>file</code>, de archivo, los dos con «Entrada del atajo».
            </li>
            <li>
              Añade «Obtener valor del diccionario» con la clave <code>speech</code> y, al final, «Mostrar resultado».
            </li>
          </ol>
        </>
      ) : (
        <button type="button" className="button" onClick={() => void create()}>
          Crear la clave para el iPhone
        </button>
      )}
      {keys.some((key) => key.kind !== 'agent') && (
        <ul className="plain">
          {keys.filter((key) => key.kind !== 'agent').map((key) => (
            <li key={key.id}>
              <span>{key.name}</span>
              <span className="plain__side">
                {`creada ${ago(key.createdAt, now)}`}
              </span>
              <button type="button" className="icon" aria-label={`Quitar la clave de ${key.name}`} onClick={() => void revoke(key.id)}>
                <Trash aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** A scoped key for an outside agent. His to make from his own session: never waits for the channel account. */
function AgentKeys() {
  const [keys, setKeys] = useState<Key[]>([]);
  const [freshAgent, setFreshAgent] = useState('');
  const [agentHome, setAgentHome] = useState(false);
  const [agentGallery, setAgentGallery] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [freshGuest, setFreshGuest] = useState('');
  const now = useNow();
  const load = () => api<{ devices: Key[] }>('/api/devices').then((reply) => setKeys(reply.devices.filter((key) => key.kind === 'agent')), () => setKeys([]));
  useEffect(() => {
    void load();
  }, []);
  const createAgent = async () => {
    try {
      const reply = await api<{ token: string }>('/api/devices', {
        name: 'Agente externo',
        agent: {
          scopes: [
            'ask',
            'tools:read',
            'tasks:create',
            'tasks:read',
            'capabilities:read',
            'reminders:read',
            'reminders:write',
            'jobs:read',
            'jobs:write',
            'failures:read',
            'failures:write',
            'home:read',
            'local:read',
            'local:write',
            'keys:renew',
            ...(agentHome ? ['home:control'] : []),
            ...(agentGallery ? ['gallery:review'] : []),
          ],
          expiresDays: 90,
          dailyBudget: 50,
        },
      });
      setFreshAgent(reply.token);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se ha podido crear la clave de agente.');
    }
  };
  const createGuest = async () => {
    const person = guestName.trim();
    if (!person) return;
    try {
      const reply = await api<{ token: string }>('/api/devices', {
        name: `Pedidos · ${person}`,
        agent: { scopes: ['finance:request'], person, expiresDays: 180, dailyBudget: 1 },
      });
      setFreshGuest(reply.token);
      setGuestName('');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se ha podido crear la clave de pedidos.');
    }
  };
  const revoke = async (id: string) => {
    await api('/api/devices', { id }, 'DELETE').catch(() => toast.error('No se ha podido quitar.'));
    await load();
  };
  return (
    <>
      <p>
        Para que otro agente tuyo, como Helen/Muse, pueda consultarla y encargarle cosas sin ser tú: lee, crea tareas, trabaja la cola de recordatorios #lo_hace_helen y lo demás te lo propone para que lo apruebes aquí. Caduca en 90 días y tiene un presupuesto de 50 turnos de modelo al día. Nace con un token de servicio derivado de tu sesión, cifrado dentro de la clave, para que funcione sin pegar tu contraseña de Recordatorios en Vercel; ese token caduca con tu sesión (30 días), pero la clave lleva el permiso keys:renew: Helen/Muse se la renueva ella sola cada mes (mismos permisos o menos, nunca más; la anterior se revoca al usar la nueva), sin que tengas que hacer nada. Solo si la sesión caduca del todo sin renovar, o tras 12 renovaciones, hace falta que crees una nueva aquí una vez. Quitar la clave la revoca al momento, y también su cadena.
      </p>
      <label className="field">
        <input type="checkbox" checked={agentHome} onChange={(event) => setAgentHome(event.target.checked)} /> También puede controlar la casa (luces; la estufa sigue pidiendo tu sí, con límites y apagado automático)
      </label>
      <label className="field">
        <input type="checkbox" checked={agentGallery} onChange={(event) => setAgentGallery(event.target.checked)} /> También puede encargar y leer la revisión mensual de Smart Gallery (informe con conteos y propuestas; nada se borra sin tu OK)
      </label>
      {freshAgent ? (
        <>
          <p>Solo se enseña esta vez. Guárdala en el almacén seguro del otro agente, nunca en un chat ni en el código:</p>
          <CopyLine text={`Bearer ${freshAgent}`} />
        </>
      ) : (
        <button type="button" className="button" onClick={() => void createAgent()}>
          Crear la clave de agente
        </button>
      )}
      {keys.length > 0 && (
        <ul className="plain">
          {keys.map((key) => (
            <li key={key.id}>
              <span>{key.name}</span>
              <span className="plain__side">
                {`${key.person ? `pedidos de ${key.person}` : 'agente'} · ${(key.scopes ?? []).join(', ')}${key.revokedAt ? ' · revocada' : key.expiresAt ? ` · caduca ${ago(key.expiresAt, now)}` : ''}${key.service ? ` · token de servicio ${key.service.revokedAt ? 'revocado' : `caduca ${ago(key.service.expiresAt, now)}`}` : ' · sin token de servicio: crea una clave nueva'}${key.renewals ? ` · renovación ${key.renewals} de 12` : ''}${key.confirmBy && !key.confirmedAt ? ` · sin confirmar: caduca ${ago(key.confirmBy, now)} si no se usa` : ''}${key.replacedBy && !key.revokedAt ? ` · sustituida: deja de valer ${ago(key.graceUntil ?? key.expiresAt ?? key.createdAt, now)}` : ''}`}
              </span>
              <button type="button" className="icon" aria-label={`Quitar la clave de ${key.name}`} onClick={() => void revoke(key.id)}>
                <Trash aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <h3>Clave de pedidos para una persona</h3>
      <p>
        Para que un compañero le pida tarjetas a Helen en individual, sin grupo: con su clave solo puede pedir bajar tarjetas o avisar de un pago, y ver sus pedidos. No ve deudas ni pedidos de nadie más, y nada se apunta hasta que tú lo apruebes. Caduca en 180 días; quítala de la lista cuando quieras y deja de valer.
      </p>
      <label className="field">
        Nombre de la persona
        <input value={guestName} onChange={(event) => setGuestName(event.target.value)} placeholder="Como le apuntas en tus cuentas" maxLength={60} />
      </label>
      {freshGuest ? (
        <>
          <p>Solo se enseña esta vez. Pásasela en privado a esa persona, nunca en un grupo:</p>
          <CopyLine text={`Bearer ${freshGuest}`} />
          <button type="button" className="button" onClick={() => setFreshGuest('')}>
            Crear otra
          </button>
        </>
      ) : (
        <button type="button" className="button" disabled={!guestName.trim()} onClick={() => void createGuest()}>
          Crear su clave de pedidos
        </button>
      )}
    </>
  );
}

/** What she keeps in his Drive: her folder, and which spreadsheets are always up to date. */
function DriveKeeps({ drive: { folder, books } }: { drive: NonNullable<HelenState['drive']> }) {
  const { act } = useData();
  const now = useNow();
  const turn = (book: BookState, on: boolean) =>
    void act({ action: 'keepBook', folder: book.folder, name: book.name, on }, (state) => ({ ...state, drive: state.drive && { ...state.drive, books: state.drive.books.map((other) => (other.folder === book.folder && other.name === book.name ? { ...other, on, problem: undefined } : other)) } }));
  const how = ({ on, at }: BookState) => (at ? `${on ? 'Al día' : 'Parado'}. Última vez: ${ago(at, now)}` : on ? 'Se sube en un momento' : 'Sin hoja en tu Drive');
  return (
    <>
      <p>
        {folder ? (
          <>
            Lo que crea y lo que le das a guardar está en{' '}
            <a className="link" href={folder} target="_blank" rel="noreferrer">
              la carpeta «Helen»
            </a>
            .
          </>
        ) : (
          'Lo que cree o le des a guardar irá a una carpeta «Helen», que se hace sola la primera vez.'
        )}
      </p>
      <h3>Hojas que pone al día sola</h3>
      <p>{books.length > 0 ? 'Las escribe enteras cada vez: si quieres añadir cosas tuyas, haz una copia.' : 'Cuando apuntes comidas, cuentas o un cuaderno, saldrán aquí.'}</p>
      {books.length > 0 && (
        <ul className="plain">
          {books.map((book) => (
            <li key={`${book.folder}/${book.name}`} className="switch">
              <span className="plain__two">
                {book.url ? (
                  <a className="link" href={book.url} target="_blank" rel="noreferrer">
                    {book.name}
                  </a>
                ) : (
                  book.name
                )}
                <small className={book.problem ? 'error' : undefined}>{book.problem ?? how(book)}</small>
              </span>
              <input type="checkbox" role="switch" aria-label={`Poner al día ${book.name}`} checked={book.on} onChange={(event) => turn(book, event.target.checked)} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** His password manager: he pastes a code in it once, and from then on it comes for what he saves here. */
function VaultSetup({ vault }: { vault?: HelenState['vault'] }) {
  const { refresh } = useData();
  const now = useNow();
  const [code, setCode] = useState('');
  const [sure, setSure] = useState(false);
  const ask = async (work: Promise<unknown>) => {
    try {
      await work;
      setSure(false);
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se ha podido. Prueba otra vez.');
    }
  };
  if (vault)
    return (
      <>
        <p>
          Conectado {ago(vault.since, now)}. Lo que guardas aquí sale cifrado de este navegador y solo se abre en tu gestor: Helen no puede leerlo, ni ver lo que ya tienes en él.
        </p>
        {vault.waiting > 0 && <p>{vault.waiting === 1 ? 'Hay una contraseña esperando' : `Hay ${vault.waiting} contraseñas esperando`} a que lo abras.</p>}
        <div className="chips">
          <a className="button" href={VAULT_APP} target="_blank" rel="noreferrer">
            Abrir mi gestor
          </a>
          <button type="button" className="button button--danger" onClick={() => (sure ? void ask(api('/api/vault/link', undefined, 'DELETE').then(() => setCode(''))) : setSure(true))}>
            {!sure ? 'Desconectar' : vault.waiting ? 'Sí, y perder lo que espera' : 'Sí, desconectarlo'}
          </button>
        </div>
      </>
    );
  return (
    <>
      <p>Le dices «la de Netflix es…» y va a tu gestor, cifrada desde aquí. Se conecta una vez.</p>
      {code ? (
        <ol>
          <li>
            Copia este código. Solo se enseña ahora y vale quince minutos:
            <CopyLine text={code} />
          </li>
          <li>
            Abre{' '}
            <a className="link" href={VAULT_APP} target="_blank" rel="noreferrer">
              tu gestor
            </a>{' '}
            y desbloquéalo.
          </li>
          <li>En sus Ajustes, toca «Conectar con Helen».</li>
          <li>Pega el código, dale a Conectar y vuelve aquí.</li>
        </ol>
      ) : (
        <button type="button" className="button" onClick={() => void ask(api<{ code: string }>('/api/vault/link', {}).then((reply) => setCode(reply.code)))}>
          Conectar mi gestor de contraseñas
        </button>
      )}
    </>
  );
}

const Var = ({ children }: { children: string }) => <code>{children}</code>;

function Connections({ features, origin, signedIn }: { features: SessionInfo['features']; origin: string; signedIn: boolean }) {
  const { state } = useData();
  const online = state?.devices.filter((device) => device.online) ?? [];
  return (
    <section>
      <h2>Dónde te escucha</h2>
      <Connection name="Tus ordenadores" on={online.length > 0} state={online.length > 0 ? `${online.map((device) => device.name).join(' y ')} en línea` : state?.devices.length ? 'Apagados' : undefined}>
        <p>En cada ordenador con Helen instalada, escribe esto una vez y contesta a lo que te pregunte: cómo se llama, si lo dejas siempre encendido y qué puede hacer en él.</p>
        <CopyLine text={`helen conectar ${origin}`} />
        <p>Para que se abra al decir «Oye Helen»:</p>
        <CopyLine text="helen assistant oye install" />
      </Connection>
      <Connection name="Siri en el iPhone" on={features.channels} state={features.channels ? 'Lista para usar' : undefined}>
        {features.channels ? <SiriSetup origin={origin} /> : <MissingAccount />}
      </Connection>
      {signedIn && (
        <Connection id="agente" name="Clave para un agente externo" on state="Disponible">
          <AgentKeys />
        </Connection>
      )}
      <Connection name="Telegram" on={features.telegram && features.channels}>
        {features.channels ? (
          features.telegram ? (
            <p>Escríbele o mándale audios al bot. Es la misma conversación que esta.</p>
          ) : (
            <p>
              En Vercel, añade <Var>TELEGRAM_BOT_TOKEN</Var> y <Var>TELEGRAM_OWNER_ID</Var> y vuelve a desplegar.
            </p>
          )
        ) : (
          <MissingAccount />
        )}
      </Connection>
      <Connection name="Echo" on={features.alexa && features.channels}>
        {features.alexa && features.channels ? (
          <p>Di «Alexa, abre Helen» y háblale. Amazon no deja cambiar la palabra «Alexa» por «Helen».</p>
        ) : (
          <>
            <p>
              En Vercel, añade <Var>ALEXA_SKILL_ID</Var>. En la consola de Alexa, la dirección de tu skill es:
            </p>
            <CopyLine text={`${origin}/api/alexa`} />
          </>
        )}
      </Connection>
      <Connection name="WhatsApp" on={false} state="Lo hace Helen de Muse">
        <p>WhatsApp no se vincula aquí: lo lleva Helen de Muse, que funciona en el móvil y en el ordenador sin dejar ningún PC encendido. Pídeselo a ella; esta Helen te deja el texto preparado y se lo encarga por la cola.</p>
      </Connection>
      <Connection id="google" name="Google: correo, calendario y Drive" on={features.google === 'connected'}>
        {features.google === 'off' && !window.HelenApp ? (
          <GoogleKeys origin={origin} />
        ) : (
          <>
            <p>{features.google === 'connected' ? 'Lee tu correo y tu calendario cuando se lo pides, envía los correos que tú apruebas y busca, guarda y ordena cosas en tu Drive.' : 'Para mirar tu calendario, contarte el correo que importa, enviar los que tú apruebes y buscar, guardar y ordenar cosas en tu Drive.'}</p>
            {state?.mail && <MailAccounts accounts={state.mail} />}
            {window.HelenApp ? (
              <p>Google no deja entrar desde dentro de una app: las cuentas se conectan y se renuevan abriendo {new URL(origin).host} en el navegador.</p>
            ) : (
              <div className="chips">
                <a className="button" href="/api/google/connect">
                  {features.google === 'connected' ? 'Añadir o renovar una cuenta' : 'Conectar Google'}
                </a>
              </div>
            )}
            {state?.drive && <DriveKeeps drive={state.drive} />}
          </>
        )}
      </Connection>
      <Connection name="Gestor de contraseñas" on={Boolean(state?.vault)} state={state?.vault?.waiting ? `${state.vault.waiting} sin recoger` : undefined}>
        {features.channels ? <VaultSetup vault={state?.vault} /> : <MissingAccount />}
      </Connection>
      {features.calls && (
        <Connection name="Llamadas de teléfono" on>
          <p>Puede llamar para pedir una cita. Siempre te pregunta antes y se presenta como tu asistente virtual.</p>
        </Connection>
      )}
      <FailureSettings />
      {!features.model && (
        <Connection name="Modelo de IA" on={false}>
          <p>
            En Vercel, añade <Var>GEMINI_API_KEY</Var>. Sin ella Helen no puede contestar.
          </p>
        </Connection>
      )}
    </section>
  );
}

function MissingAccount() {
  return (
    <p>
      Fuera de esta página Helen necesita entrar sola en Recordatorios. En Vercel, añade <Var>RECORDATORIOS_EMAIL</Var> y <Var>RECORDATORIOS_PASSWORD</Var>.
    </p>
  );
}

export default function SettingsPage() {
  const { session, state, signOut, act } = useData();
  const now = useNow();
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => '',
  );
  const [sure, setSure] = useState(false);
  const ready = session !== null;
  // "Conecta tus cuentas" brings him to the part it is about, open.
  useEffect(() => {
    const part = ready && window.location.hash.length > 1 ? document.getElementById(window.location.hash.slice(1)) : null;
    part?.setAttribute('open', '');
    part?.scrollIntoView();
  }, [ready]);
  if (!session) return <div className="page page--wait" aria-busy="true" />;

  return (
    <div className="page">
      <h1>Ajustes</h1>
      <VoiceSettings live={session.features.live} />
      <Connections features={session.features} origin={origin} signedIn={session.signedIn} />
      {session.signedIn && window.HelenApp && <MobileApp app={window.HelenApp} />}
      <Spots origin={origin} />
      {session.signedIn && <Security />}
      {state?.details && <Details details={state.details} />}
      <Quiet />
      <Contacts />
      <Nudges />
      <Facts />
      {state && state.devices.length > 0 && (
        <section>
          <h2>Tus ordenadores</h2>
          <ul className="plain">
            {state.devices.map((device) => (
              <li key={device.id}>
                <span>{device.name}</span>
                <span className="plain__side">{device.online ? 'encendido' : device.at ? ago(device.at, now) : 'sin conectar'}</span>
                <button type="button" className="icon" aria-label={`Olvidar ${device.name}`} onClick={() => void act({ action: 'forgetDevice', id: device.id })}>
                  <Trash aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2>Cuenta</h2>
        <p>{session.demo ? 'Modo de prueba, sin cuenta.' : session.email}</p>
        <div className="chips">
          {!session.demo && (
            <button type="button" className="button" onClick={() => void signOut()}>
              Salir
            </button>
          )}
          <button
            type="button"
            className="button button--danger"
            onClick={() => {
              if (!sure) return setSure(true);
              setSure(false);
              void act({ action: 'forgetChat' }).then((ok) => ok && toast('Conversación borrada'));
            }}
          >
            {sure ? 'Sí, borrarla entera' : 'Borrar la conversación'}
          </button>
        </div>
      </section>
    </div>
  );
}
