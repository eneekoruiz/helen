'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

import { usePathname } from 'next/navigation';

import { Trash } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import { api } from '@/lib/client/api';
import { CONNECTIONS, type ConnectionId } from '@/lib/conexiones';
import { VAULT_APP, type BookState, type HelenState } from '@/lib/contract';
import { ago } from '@/lib/dates';

import { GuestKeys, MuseLink, type Key } from './AgentKeys';
import { Connection, CopyLine } from './Connection';
import GoogleKeys from './GoogleKeys';
import { useData } from './HelenProvider';
import MailAccounts from './MailAccounts';

/** The shortcut of his iPhone, with a key that opens her from outside a browser. It is shown once, when it is made. */
function SiriSetup({ origin }: { origin: string }) {
  const now = useNow();
  const [keys, setKeys] = useState<Key[]>([]);
  const [fresh, setFresh] = useState('');
  const load = () =>
    api<{ devices: Key[] }>('/api/devices').then(
      (reply) => setKeys(reply.devices.filter(({ kind }) => kind !== 'agent')),
      () => setKeys([]),
    );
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
              En Cuerpo elige Formulario y añade tres campos: <code>text</code>, de texto, con la entrada solicitada; <code>link</code>, de texto, y <code>file</code>, de archivo, los dos con «Entrada
              del atajo».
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
      {keys.length > 0 && (
        <ul className="plain">
          {keys.map((key) => (
            <li key={key.id}>
              <span className="plain__two">
                {key.name}
                <small>Creada {ago(key.createdAt, now)}</small>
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

/** A computer joins with one line pasted in it. The code goes inside: there is nothing to type and no password. */
export function AddComputer({ origin }: { origin: string }) {
  const { act } = useData();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const ask = () => {
    setBusy(true);
    void act({ action: 'pairDevice' }).then((done) => {
      setBusy(false);
      if (done?.code) setCode(done.code);
    });
  };
  if (!code)
    return (
      <button type="button" className="button button--main" onClick={ask} disabled={busy}>
        {busy ? 'Un momento…' : 'Añadir un ordenador'}
      </button>
    );
  return (
    <>
      <p>Pega esta línea en el terminal de ese ordenador, con Helen ya instalada:</p>
      <CopyLine text={`helen conectar ${origin} --codigo ${code}`} />
      <p className="empty">Vale diez minutos y una sola vez. Al terminar sale aquí.</p>
      <button type="button" className="button" onClick={ask} disabled={busy}>
        Otro código
      </button>
    </>
  );
}

/** What is done once, by whoever sets her up. Somebody who only uses her has nothing to understand here. */
function Once({ children }: { children: ReactNode }) {
  return (
    <>
      <p>Todavía no está disponible aquí: falta prepararlo una vez en el servidor. Después será tocar un botón.</p>
      <details className="fold">
        <summary>Soy quien monta Helen</summary>
        {children}
      </details>
    </>
  );
}
const Var = ({ children }: { children: string }) => <code>{children}</code>;
const Account = () => (
  <p>
    Fuera de esta página Helen necesita entrar sola en Recordatorios. En Vercel, añade <Var>RECORDATORIOS_EMAIL</Var> y <Var>RECORDATORIOS_PASSWORD</Var> y vuelve a desplegar.
  </p>
);


interface MerossState {
  connected: boolean;
  email?: string;
  devices: string[];
  fromServer: boolean;
}

/**
 * «Conectar Meross»: his Meross email and password, here in Helen. She signs
 * in once to check them and keeps them sealed; nobody touches Vercel.
 * Meross gives OAuth account linking only to Google, Alexa and SmartThings,
 * so this form is the connect button a normal user gets.
 */
function MerossSetup() {
  const [state, setState] = useState<MerossState | null>(null);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');
  const load = () =>
    api<MerossState>('/api/meross').then(setState, () => setState({ connected: false, devices: [], fromServer: false }));
  useEffect(() => {
    void load();
  }, []);
  const connect = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setWrong('');
    try {
      const done = await api<{ email: string; devices: string[] }>('/api/meross', {
        email: String(form.get('email') ?? ''),
        password: String(form.get('password') ?? ''),
      });
      toast.success(done.devices.length ? `Meross conectado: ${done.devices.join(', ')}.` : 'Meross conectado. Tu cuenta no tiene aparatos todavía.');
      await load();
    } catch (error) {
      setWrong(error instanceof Error ? error.message : 'No se ha podido conectar Meross.');
    } finally {
      setBusy(false);
    }
  };
  const disconnect = async () => {
    setBusy(true);
    try {
      await api('/api/meross', undefined, 'DELETE');
      toast.success('Meross desconectado.');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se ha podido desconectar.');
    } finally {
      setBusy(false);
    }
  };
  if (!state) return <p>Mirando tu cuenta Meross…</p>;
  if (state.connected)
    return (
      <>
        <p>
          Conectado como {state.email}. {state.devices.length ? `Tus aparatos: ${state.devices.join(', ')}.` : 'Tu cuenta no tiene aparatos todavía.'} Pídeme
          encender o apagar por su nombre; lo que calienta te pide el sí y se apaga solo.
        </p>
        <button type="button" className="button" disabled={busy} onClick={() => void disconnect()}>
          Desconectar Meross
        </button>
      </>
    );
  return (
    <form className="gkeys" onSubmit={(event) => void connect(event)}>
      <p>
        {state.fromServer
          ? 'Meross ya funciona desde el servidor. Si conectas tu cuenta aquí, manda la tuya y ya no hace falta tocar el servidor.'
          : 'Escribe el correo y la contraseña de tu cuenta Meross, los de la app. Helen entra una vez para comprobarlos, ve tus aparatos y los guarda cifrados. No hay que tocar ningún servidor.'}
      </p>
      <label className="field">
        Correo de Meross
        <input name="email" type="email" required autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="tu@correo.com" />
      </label>
      <label className="field">
        Contraseña de Meross
        <input name="password" type="password" required autoComplete="current-password" />
      </label>
      {wrong && (
        <p role="alert" className="gkeys__wrong">
          {wrong}
        </p>
      )}
      <button type="submit" className="button button--main" disabled={busy}>
        {busy ? 'Conectando…' : 'Conectar Meross'}
      </button>
      <p>
        <small>Si entras en la app Meross con código o con Google y no tienes contraseña, créale una en la app (perfil, seguridad) y vuelve aquí.</small>
      </p>
    </form>
  );
}

interface PhilipsState {
  connected: boolean;
  email?: string;
  devices: string[];
}

/**
 * «Conectar Philips Air+»: his Air+ email, Philips mails him a code, he
 * writes the code here and Helen keeps the tokens sealed. No password, and
 * nobody touches Vercel.
 */
function PhilipsSetup() {
  const [state, setState] = useState<PhilipsState | null>(null);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');
  const [sentTo, setSentTo] = useState('');
  const sending = useRef(false);
  // A failed reload never un-connects what the server just confirmed: only
  // the first look, with nothing known yet, may fall back to «not connected».
  const load = (keep = false) =>
    api<PhilipsState>('/api/philips').then(setState, () => {
      if (!keep) setState({ connected: false, devices: [] });
    });
  useEffect(() => {
    void load();
  }, []);
  const askCode = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    setBusy(true);
    setWrong('');
    try {
      await api('/api/philips', { action: 'otp', email });
      setSentTo(email);
      toast.success(`Philips te ha mandado un código a ${email}.`);
    } catch (error) {
      setWrong(error instanceof Error ? error.message : 'Philips no ha mandado el código.');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const connect = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setWrong('');
    try {
      const done = await api<{ email: string; devices: string[] }>('/api/philips', {
        action: 'connect',
        email: sentTo,
        code: String(form.get('code') ?? '').trim(),
      });
      toast.success(done.devices.length ? `Philips conectado: ${done.devices.join(', ')}.` : 'Philips conectado.');
      // The server read it back as connected before answering: that is the
      // state, whatever a reload right after manages to fetch.
      setState({ connected: true, email: done.email, devices: done.devices });
      setSentTo('');
      await load(true);
    } catch (error) {
      setWrong(error instanceof Error ? error.message : 'No se ha podido conectar Philips.');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const disconnect = async () => {
    setBusy(true);
    try {
      await api('/api/philips', undefined, 'DELETE');
      toast.success('Philips desconectado.');
      setState({ connected: false, devices: [] });
      await load(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se ha podido desconectar.');
    } finally {
      setBusy(false);
    }
  };
  if (!state) return <p>Mirando tu cuenta Philips…</p>;
  if (state.connected)
    return (
      <>
        <p>
          Conectado como {state.email}. {state.devices.length ? `Tu purificador: ${state.devices.join(', ')}.` : ''} Pídeme ponerlo en modo sueño, suave o turbo, o
          encenderlo y apagarlo. Al llegar a casa lo dejo en sueño y al salir, en turbo.
        </p>
        <button type="button" className="button" disabled={busy} onClick={() => void disconnect()}>
          Desconectar Philips
        </button>
      </>
    );
  if (sentTo)
    return (
      <form className="gkeys" onSubmit={(event) => void connect(event)}>
        <p>Philips te ha mandado un código a {sentTo}. Escríbelo aquí tal cual te llegue; Helen lo cambia por la conexión y guarda los tokens cifrados. No hace falta tu contraseña.</p>
        <label className="field">
          Código de Philips
          <input name="code" type="text" inputMode="numeric" autoComplete="one-time-code" required autoCapitalize="none" spellCheck={false} placeholder="123456" />
        </label>
        {wrong && (
          <p role="alert" className="gkeys__wrong">
            {wrong}
          </p>
        )}
        <button type="submit" className="button button--main" disabled={busy}>
          {busy ? 'Conectando…' : 'Conectar Philips Air+'}
        </button>
        <button type="button" className="button" disabled={busy} onClick={() => setSentTo('')}>
          Pedir otro código
        </button>
      </form>
    );
  return (
    <form className="gkeys" onSubmit={(event) => void askCode(event)}>
      <p>
        Escribe el correo de tu cuenta Philips Air+, el de la app donde está el purificador. Philips te mandará un código a ese correo y lo escribes aquí: sin
        contraseña y sin tocar ningún servidor.
      </p>
      <label className="field">
        Correo de Philips Air+
        <input name="email" type="email" required autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="tu@correo.com" />
      </label>
      {wrong && (
        <p role="alert" className="gkeys__wrong">
          {wrong}
        </p>
      )}
      <button type="submit" className="button button--main" disabled={busy}>
        {busy ? 'Mandando…' : 'Mandarme el código'}
      </button>
    </form>
  );
}

export interface Row {
  id: ConnectionId | 'pedidos' | 'llamadas' | 'modelo';
  name: string;
  on: boolean;
  state?: string;
  body: ReactNode;
}

/** How each connection is and what is done with it: the same in Ajustes and in the card of the conversation. */
export function useConnections(): Row[] {
  const { session, state, act } = useData();
  const now = useNow();
  const path = usePathname();
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => '',
  );
  if (!session) return [];
  const { features, signedIn } = session;
  const devices = state?.devices ?? [];
  const online = devices.filter((device) => device.online);
  const google = features.google === 'connected';
  const vault = state?.vault;
  const row = (id: ConnectionId, on: boolean, body: ReactNode, how?: string): Row => ({ id, name: CONNECTIONS[id], on, ...(how ? { state: how } : {}), body });
  return [
    // A key carries his session, so these need nothing of the server.
    ...(signedIn
      ? [
          row('muse', Boolean(state?.muse?.on), <MuseLink origin={origin} />, state?.muse?.seen ? `Vino ${ago(state.muse.seen, now)}` : undefined),
          { id: 'pedidos' as const, name: 'Pedidos de una persona', on: false, state: 'Opcional', body: <GuestKeys /> },
        ]
      : []),
    row(
      'google',
      google,
      <>
        <p>
          {google
            ? 'Lee tu correo y tu calendario cuando se lo pides, envía los correos que tú apruebas y busca, guarda y ordena cosas en tu Drive.'
            : 'Para mirar tu calendario, contarte el correo que importa, enviar los que tú apruebes y ordenar tu Drive.'}
        </p>
        {features.google === 'off' ? (
          <Once>
            <GoogleKeys origin={origin} />
          </Once>
        ) : (
          <>
            {state?.mail && <MailAccounts accounts={state.mail} />}
            {window.HelenApp ? (
              <>
                <p>Google no deja entrar desde dentro de una app: se hace en el navegador y aquí sale conectado.</p>
                <a className="button button--main" href={`${origin}/settings#google`} target="_blank" rel="noreferrer">
                  Abrirlo en el navegador
                </a>
              </>
            ) : (
              <a className={google ? 'button' : 'button button--main'} href={`/api/google/connect?vuelta=${encodeURIComponent(path)}`}>
                {google ? 'Añadir o renovar una cuenta' : 'Conectar Google'}
              </a>
            )}
            {state?.drive && <DriveKeeps drive={state.drive} />}
          </>
        )}
      </>,
    ),
    row(
      'gestor',
      Boolean(vault),
      features.channels || vault ? (
        <VaultSetup vault={vault} />
      ) : (
        <Once>
          <Account />
        </Once>
      ),
      vault?.waiting ? `${vault.waiting} sin recoger` : undefined,
    ),
    row('meross', features.meross, <MerossSetup />, features.meross ? 'Conectado' : undefined),
    row('philips', features.philips, <PhilipsSetup />, features.philips ? 'Conectado' : undefined),
    row(
      'ordenadores',
      online.length > 0,
      <>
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
        <AddComputer origin={origin} />
        <details className="fold">
          <summary>Que se abra al decir «Oye Helen»</summary>
          <CopyLine text="helen assistant oye install" />
        </details>
      </>,
      online.length > 0 ? `${online.map((device) => device.name).join(' y ')} en línea` : devices.length ? 'Apagados' : undefined,
    ),
    row(
      'siri',
      features.channels,
      !features.channels ? (
        <Once>
          <Account />
        </Once>
      ) : window.HelenApp?.phone === 'ios' ? (
        <p>Con esta app no hay que configurar nada: di «Oye Siri, habla con Helen».</p>
      ) : (
        <>
          <p>Lo más cómodo es la app del iPhone: con ella basta decir «Oye Siri, habla con Helen».</p>
          <details className="fold">
            <summary>Sin la app, con un atajo</summary>
            <SiriSetup origin={origin} />
          </details>
        </>
      ),
      features.channels ? 'Lista para usar' : undefined,
    ),
    row(
      'telegram',
      features.telegram && features.channels,
      features.telegram && features.channels ? (
        <p>Escríbele o mándale audios al bot. Es la misma conversación que esta.</p>
      ) : (
        <Once>
          {!features.channels && <Account />}
          <p>
            En Vercel, añade <Var>TELEGRAM_BOT_TOKEN</Var> y <Var>TELEGRAM_OWNER_ID</Var> y vuelve a desplegar.
          </p>
        </Once>
      ),
    ),
    row(
      'echo',
      features.alexa && features.channels,
      features.alexa && features.channels ? (
        <p>Configurada en el servidor. Di «Alexa, abre asistente helen» y háblale: hasta oír «Dime.» no está probada en tu Echo. Es de entrada (tú le hablas); no controla dispositivos de Amazon ni anuncia sin que hables primero.</p>
      ) : (
        <Once>
          {!features.channels && <Account />}
          <p>
            En la consola de Alexa crea una skill Custom (español ES, «Provision your own»), pega el modelo del repo, pon de Endpoint esta dirección y copia el Skill ID en <Var>ALEXA_SKILL_ID</Var> en Vercel:
          </p>
          <CopyLine text={`${origin}/api/alexa`} />
        </Once>
      ),
    ),
    ...(features.calls ? [{ id: 'llamadas' as const, name: 'Llamadas de teléfono', on: true, body: <p>Puede llamar para pedir una cita. Siempre te pregunta antes y se presenta como tu asistente virtual.</p> }] : []),
    ...(features.model
      ? []
      : [
          {
            id: 'modelo' as const,
            name: 'Modelo de IA',
            on: false,
            body: (
              <p>
                En Vercel, añade <Var>GEMINI_API_KEY</Var>. Sin ella Helen no puede contestar.
              </p>
            ),
          },
        ]),
  ];
}

const GROUPS: ReadonlyArray<{ title: string; ids: ReadonlyArray<Row['id']> }> = [
  { title: 'Quién más puede pedirme cosas', ids: ['muse', 'pedidos'] },
  { title: 'Tus cuentas', ids: ['google', 'gestor', 'meross', 'philips'] },
  { title: 'Dónde te escucha', ids: ['ordenadores', 'siri', 'telegram', 'echo', 'llamadas', 'modelo'] },
];

/** All of them, in Ajustes. */
export default function Connections() {
  const rows = useConnections();
  return GROUPS.map(({ title, ids }) => {
    const mine = ids.flatMap((id) => rows.find((row) => row.id === id) ?? []);
    return mine.length ? (
      <section key={title}>
        <h2>{title}</h2>
        {mine.map(({ id, name, on, state, body }) => (
          <Connection key={id} id={id} name={name} on={on} state={state}>
            {body}
          </Connection>
        ))}
      </section>
    ) : null;
  });
}

/** One of them, where he is talking to her. It says how it is now, so once it is made the same card says so. */
export function ConnectCard({ what }: { what: ConnectionId }) {
  const row = useConnections().find(({ id }) => id === what);
  if (!row) return null;
  const { name, on, state, body } = row;
  return (
    <section className="card connect" data-on={on} aria-label={`Conexión: ${name}`}>
      <h3 className="card__title connect__title">
        <span className="connection__dot" aria-hidden="true" />
        {name}
        <small>{on ? (state ?? 'Conectado') : (state ?? 'Sin conectar')}</small>
      </h3>
      {on ? (
        <details className="fold">
          <summary>Cambiarlo</summary>
          <div className="connection__how">{body}</div>
        </details>
      ) : (
        <div className="connection__how">{body}</div>
      )}
    </section>
  );
}
