'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

import { Bell, Brain, CircleUser, ContactRound, LockKeyhole, MapPin, MessageCircle, Plug, Smartphone, Trash, Volume2 } from 'lucide-react';
import { toast } from 'sonner';

import { Connection, CopyLine } from '@/components/Connection';
import Contacts from '@/components/Contacts';
import Details from '@/components/Details';
import GoogleKeys from '@/components/GoogleKeys';
import { useData, useTalk } from '@/components/HelenProvider';
import MailAccounts from '@/components/MailAccounts';
import Facts from '@/components/mano/Facts';
import MobileApp from '@/components/MobileApp';
import Nudges from '@/components/Nudges';
import Quiet from '@/components/Quiet';
import Sections, { type Part } from '@/components/Sections';
import Security from '@/components/Security';
import Spots from '@/components/Spots';
import { useNow } from '@/hooks/useNow';
import { api } from '@/lib/client/api';
import { VAULT_APP, type BookState, type HelenState, type SessionInfo } from '@/lib/contract';
import { ago, dayMonth } from '@/lib/dates';
import { DETAILS } from '@/lib/details';
import { LiveSession } from '@/lib/live/session';
import { listed } from '@/lib/money';

interface Key {
  id: string;
  name: string;
  createdAt: string;
  kind?: 'device' | 'agent';
  scopes?: string[];
  person?: string;
  expiresAt?: string;
  revokedAt?: string;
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
  const names = useSyncExternalStore(voicesChanged, spanishVoices, () => '')
    .split('\n')
    .filter(Boolean);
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
      <div className="plain">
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
      </div>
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
        <input
          type="range"
          min={0.8}
          max={1.5}
          step={0.05}
          value={rate}
          onChange={(event) => setRate(Number(event.target.value))}
          onPointerUp={() => setVoice({ rate })}
          onKeyUp={() => setVoice({ rate })}
        />
      </label>
      <button type="button" className="button" onClick={test} disabled={sounding}>
        {sounding ? 'Escúchala…' : 'Probar la voz'}
      </button>
    </section>
  );
}

/** The keys that open her from outside a browser. Each one is shown once, when it is made. */
function useKeys() {
  const [keys, setKeys] = useState<Key[]>([]);
  const load = () =>
    api<{ devices: Key[] }>('/api/devices').then(
      (reply) => setKeys(reply.devices),
      () => setKeys([]),
    );
  useEffect(() => {
    void load();
  }, []);
  const create = async (asked: object): Promise<string> => {
    try {
      const { token } = await api<{ token: string }>('/api/devices', asked);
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
  return { keys, create, revoke };
}

type Keys = ReturnType<typeof useKeys>;

function KeyList({ keys, revoke }: { keys: Key[]; revoke: Keys['revoke'] }) {
  const now = useNow();
  if (!keys.length) return null;
  return (
    <ul className="plain">
      {keys.map((key) => (
        <li key={key.id}>
          <span className="plain__two">
            {key.person ?? key.name}
            <small>
              {key.revokedAt ? 'Ya no vale' : key.expiresAt ? `Vale hasta el ${dayMonth(key.expiresAt)}` : `Creada ${ago(key.createdAt, now)}`}
              {key.scopes?.includes('home:control') ? ', controla la casa' : ''}
              {key.scopes?.includes('gallery:review') ? ', revisa Smart Gallery' : ''}
            </small>
          </span>
          <button type="button" className="icon" aria-label={`Quitar la clave de ${key.person ?? key.name}`} onClick={() => void revoke(key.id)}>
            <Trash aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function SiriSetup({ origin, all: { keys, create, revoke } }: { origin: string; all: Keys }) {
  const [fresh, setFresh] = useState('');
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
              En Cuerpo elige Formulario y añade tres campos: <code>text</code>, de texto, con la entrada solicitada; <code>link</code>, de texto, y <code>file</code>, de archivo, los dos con «Entrada
              del atajo».
            </li>
            <li>
              Añade «Obtener valor del diccionario» con la clave <code>speech</code> y, al final, «Mostrar resultado».
            </li>
          </ol>
        </>
      ) : (
        <button type="button" className="button" onClick={() => void create({ name: 'iPhone' }).then(setFresh)}>
          Crear la clave para el iPhone
        </button>
      )}
      <KeyList keys={keys.filter(({ kind }) => kind !== 'agent')} revoke={revoke} />
    </>
  );
}

const READS = ['ask', 'tools:read', 'tasks:create', 'tasks:read', 'capabilities:read', 'reminders:read', 'reminders:write', 'jobs:read', 'jobs:write', 'failures:read', 'failures:write', 'home:read'];

/** Another assistant of his, with a key of its own. */
function AgentSetup({ all: { keys, create, revoke } }: { all: Keys }) {
  const [fresh, setFresh] = useState('');
  const [home, setHome] = useState(false);
  const [gallery, setGallery] = useState(false);
  const scopes = [...READS, ...(home ? ['home:control'] : []), ...(gallery ? ['gallery:review'] : [])];
  return (
    <>
      <p>
        Para que otro asistente tuyo, como Helen de Muse, me pregunte y me encargue cosas con su propia clave. Lee y crea tareas; lo demás te lo propone y lo apruebas tú. Vale 90 días y 50 preguntas
        al día.
      </p>
      <label className="switch">
        <span className="auto__name">
          Controlar la casa
          <small>Las luces. La estufa sigue pidiendo tu sí y se apaga sola.</small>
        </span>
        <input type="checkbox" role="switch" checked={home} onChange={(event) => setHome(event.target.checked)} />
      </label>
      <label className="switch">
        <span className="auto__name">
          Revisar Smart Gallery
          <small>Encarga y lee el informe de cada mes. No borra nada sin tu permiso.</small>
        </span>
        <input type="checkbox" role="switch" checked={gallery} onChange={(event) => setGallery(event.target.checked)} />
      </label>
      {fresh ? (
        <>
          <p>Solo se enseña esta vez. Guárdala donde ese asistente guarde sus claves, nunca en un chat:</p>
          <CopyLine text={`Bearer ${fresh}`} />
        </>
      ) : (
        <button type="button" className="button" onClick={() => void create({ name: 'Agente externo', agent: { scopes, expiresDays: 90, dailyBudget: 50 } }).then(setFresh)}>
          Crear su clave
        </button>
      )}
      <KeyList keys={keys.filter(({ kind, person }) => kind === 'agent' && !person)} revoke={revoke} />
    </>
  );
}

/** Someone who asks him for cards: his key only does that. */
function GuestSetup({ all: { keys, create, revoke } }: { all: Keys }) {
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState('');
  const person = name.trim();
  return (
    <>
      <p>Con su clave solo puede pedirte tarjetas, avisarte de un pago y ver sus pedidos. No ve tus cuentas ni lo de nadie más, y nada se apunta hasta que lo apruebes. Vale 180 días.</p>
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
            Cómo se llama
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Como sale en tus cuentas" maxLength={60} />
          </label>
          <button
            type="button"
            className="button"
            disabled={!person}
            onClick={() =>
              void create({ name: `Pedidos · ${person}`, agent: { scopes: ['finance:request'], person, expiresDays: 180, dailyBudget: 1 } }).then((token) => {
                setFresh(token);
                if (token) setName('');
              })
            }
          >
            Crear su clave
          </button>
        </>
      )}
      <KeyList keys={keys.filter(({ person }) => person)} revoke={revoke} />
    </>
  );
}

/** What she keeps in his Drive: her folder, and which spreadsheets are always up to date. */
function DriveKeeps({ drive: { folder, books } }: { drive: NonNullable<HelenState['drive']> }) {
  const { act } = useData();
  const now = useNow();
  const turn = (book: BookState, on: boolean) =>
    void act({ action: 'keepBook', folder: book.folder, name: book.name, on }, (state) => ({
      ...state,
      drive: state.drive && { ...state.drive, books: state.drive.books.map((other) => (other.folder === book.folder && other.name === book.name ? { ...other, on, problem: undefined } : other)) },
    }));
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
        <p>Conectado {ago(vault.since, now)}. Lo que guardas aquí sale cifrado de este navegador y solo se abre en tu gestor: Helen no puede leerlo, ni ver lo que ya tienes en él.</p>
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

const count = (keys: number) => (keys === 0 ? 'Nadie' : keys === 1 ? 'Una clave' : `${keys} claves`);

function Connections({ features, origin }: { features: SessionInfo['features']; origin: string }) {
  const { state, act } = useData();
  const now = useNow();
  const all = useKeys();
  const devices = state?.devices ?? [];
  const online = devices.filter((device) => device.online);
  return (
    <>
      <section>
        <h2>Tus cuentas</h2>
        <Connection id="google" name="Google: correo, calendario y Drive" on={features.google === 'connected'}>
          {features.google === 'off' && !window.HelenApp ? (
            <GoogleKeys origin={origin} />
          ) : (
            <>
              <p>
                {features.google === 'connected'
                  ? 'Lee tu correo y tu calendario cuando se lo pides, envía los correos que tú apruebas y busca, guarda y ordena cosas en tu Drive.'
                  : 'Para mirar tu calendario, contarte el correo que importa, enviar los que tú apruebes y buscar, guardar y ordenar cosas en tu Drive.'}
              </p>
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
      </section>
      <section>
        <h2>Dónde te escucha</h2>
        <Connection name="Tus ordenadores" on={online.length > 0} state={online.length > 0 ? `${online.map((device) => device.name).join(' y ')} en línea` : devices.length ? 'Apagados' : undefined}>
          {devices.length > 0 && (
            <ul className="plain">
              {devices.map((device) => (
                <li key={device.id}>
                  <span className="plain__two">
                    {device.name}
                    <small>{device.online ? 'Encendido' : device.at ? `Visto ${ago(device.at, now)}` : 'Aún no se ha conectado'}</small>
                  </span>
                  <button type="button" className="icon" aria-label={`Olvidar ${device.name}`} onClick={() => void act({ action: 'forgetDevice', id: device.id })}>
                    <Trash aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p>En cada ordenador con Helen instalada, escribe esto una vez y contesta a lo que te pregunte: cómo se llama, si lo dejas siempre encendido y qué puede hacer en él.</p>
          <CopyLine text={`helen conectar ${origin}`} />
          <p>Para que se abra al decir «Oye Helen»:</p>
          <CopyLine text="helen assistant oye install" />
        </Connection>
        <Connection name="Siri en el iPhone" on={features.channels} state={features.channels ? 'Lista para usar' : undefined}>
          {features.channels ? <SiriSetup origin={origin} all={all} /> : <MissingAccount />}
        </Connection>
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
        <Connection name="WhatsApp" on state="Lo hace Helen de Muse">
          <p>De WhatsApp se encarga Helen de Muse, que no necesita ningún ordenador encendido. Pídeme el mensaje: te lo dejo escrito y se lo paso.</p>
        </Connection>
        <Connection name="Llamadas de teléfono" on={features.calls}>
          <p>
            {features.calls ? (
              'Puede llamar para pedir una cita. Siempre te pregunta antes y se presenta como tu asistente virtual.'
            ) : (
              <>
                Hace falta una cuenta de Twilio, que se paga por minuto. En Vercel, añade <Var>TWILIO_ACCOUNT_SID</Var>, <Var>TWILIO_AUTH_TOKEN</Var> y <Var>TWILIO_FROM</Var>.
              </>
            )}
          </p>
        </Connection>
        {!features.model && (
          <Connection name="Modelo de IA" on={false}>
            <p>
              En Vercel, añade <Var>GEMINI_API_KEY</Var>. Sin ella Helen no puede contestar.
            </p>
          </Connection>
        )}
      </section>
      {features.channels && (
        <section>
          <h2>Quién más puede pedirme cosas</h2>
          <Connection
            name="Otro asistente tuyo"
            on={all.keys.some(({ kind, person }) => kind === 'agent' && !person)}
            state={count(all.keys.filter(({ kind, person }) => kind === 'agent' && !person).length)}
          >
            <AgentSetup all={all} />
          </Connection>
          <Connection name="Pedidos de tarjetas" on={all.keys.some(({ person }) => person)} state={count(all.keys.filter(({ person }) => person).length)}>
            <GuestSetup all={all} />
          </Connection>
        </section>
      )}
    </>
  );
}

function MissingAccount() {
  return (
    <p>
      Fuera de esta página Helen necesita entrar sola en Recordatorios. En Vercel, añade <Var>RECORDATORIOS_EMAIL</Var> y <Var>RECORDATORIOS_PASSWORD</Var>.
    </p>
  );
}

function Account({ session }: { session: SessionInfo }) {
  const { signOut, act } = useData();
  const [sure, setSure] = useState(false);
  return (
    <section>
      <p>{session.demo ? 'Modo de prueba, sin cuenta.' : `Entras con ${session.email}.`}</p>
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
  );
}

export default function SettingsPage() {
  const { session, state } = useData();
  const { voice } = useTalk();
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => '',
  );
  if (!session) return <div className="page page--wait" aria-busy="true" />;
  const { features, signedIn } = session;
  const app = signedIn ? window.HelenApp : undefined;
  const { quiet, details, people, places, balance } = state ?? {};
  const spots = places?.spots.length ?? 0;
  const on = [features.google === 'connected' && 'Google', features.channels && 'Siri', features.telegram && 'Telegram', features.alexa && 'Echo'].filter((name) => name !== false);
  const groups: Array<{ title: string; parts: Part[] }> = [
    {
      title: 'Cómo te habla',
      parts: [
        { id: 'voz', label: 'Voz', Icon: Volume2, tint: '#cf3d78', text: voice.on ? 'Habla en voz alta' : 'Solo escribe' },
        {
          id: 'avisos',
          label: 'Avisos',
          has: ['tranquilo', 'avisos-dinero'],
          Icon: Bell,
          tint: '#d9650a',
          text: quiet && quiet.from === quiet.to ? 'A cualquier hora' : `En silencio de ${quiet?.from ?? '23:00'} a ${quiet?.to ?? '08:00'}`,
        },
        ...(details ? [{ id: 'detalles', label: 'Detalles', Icon: MessageCircle, tint: '#a87000', text: `${DETAILS.length - details.off.length} de ${DETAILS.length} encendidos` }] : []),
      ],
    },
    {
      title: 'Lo que sabe de ti',
      parts: [
        { id: 'memoria', label: 'Lo que sé de ti', Icon: Brain, tint: '#7c4dd6', text: 'Míralo y corrígelo' },
        { id: 'contactos', label: 'Contactos', Icon: ContactRound, tint: '#268a45', text: people?.count ? `${people.count.toLocaleString('es-ES')} de tu móvil` : 'Tráelos de tu móvil' },
        ...(balance ? [{ id: 'sitios', label: 'Tus sitios', Icon: MapPin, tint: '#0a7fc2', text: spots ? `${spots === 1 ? 'Uno guardado' : `${spots} guardados`}` : 'Todavía ninguno' }] : []),
      ],
    },
    {
      title: 'Conexiones y seguridad',
      parts: [
        { id: 'conexiones', label: 'Conexiones', Icon: Plug, tint: '#3b55d9', text: on.length ? listed(on) : 'Falta conectar Google', has: ['google'] },
        ...(app ? [{ id: 'app', label: 'App del móvil', Icon: Smartphone, tint: '#5a6175', text: 'Lo que no puede hacer la web' }] : []),
        ...(signedIn ? [{ id: 'seguridad', label: 'Seguridad', Icon: LockKeyhole, tint: '#5a6175', text: 'Tu cara, el cifrado y dónde está abierta' }] : []),
        { id: 'cuenta', label: 'Cuenta', Icon: CircleUser, tint: '#5a6175', text: session.demo ? 'Modo de prueba' : session.email },
      ],
    },
  ];
  return (
    <Sections title="Ajustes" groups={groups}>
      {(id) => {
        if (id === 'voz') return <VoiceSettings live={features.live} />;
        if (id === 'avisos')
          return (
            <>
              <Quiet />
              <Nudges />
            </>
          );
        if (id === 'detalles') return details && <Details details={details} />;
        if (id === 'memoria') return <Facts />;
        if (id === 'contactos') return <Contacts />;
        if (id === 'sitios') return <Spots origin={origin} />;
        if (id === 'conexiones') return <Connections features={features} origin={origin} />;
        if (id === 'app') return app && <MobileApp app={app} />;
        if (id === 'seguridad') return <Security />;
        return <Account session={session} />;
      }}
    </Sections>
  );
}
