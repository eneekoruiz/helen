/** Who is asking: his Recordatorios session in a sealed cookie, or the demo that travels in the browser. */
import type { LockedWhy, SessionInfo } from '../lib/contract.ts';
import { AFTER, barrier, cameIn, closed, closePlace, isGone, placeName, readAccess, visited, type Ticket } from './access.ts';
import { createContext } from './context.ts';
import { newId, seal, unseal } from './crypto.ts';
import { StoreDocs } from './docs.ts';
import { DemoStore } from './demo.ts';
import { env, redact } from './env.ts';
import { mainModel } from './gemini.ts';
import { callsEnabled } from './gestiones/index.ts';
import { googleState } from './google/auth.ts';
import { merossReady } from './meross.ts';
import { philipsReady } from './philips.ts';
import { ApiError, clientIp, limit, origin } from './http.ts';
import { claims, login, RemoteStore, type Store } from './recordatorios.ts';
import { identitySeeded, isHisAccount, isOwner, needTwoSteps, ownerClaims, ownLogin, seedIdentity, seedOwnPassword } from './identity.ts';
import { hasOwnDb, ownStore, withOwnDb } from './ownStore.ts';
import { safeTimeZone } from './time.ts';

const COOKIE = 'helen';
/** His face was seen a moment ago. */
const SEEN = 'helen_vista';
const MONTH_SECONDS = 30 * 86_400;

interface Session extends Ticket {
  token: string;
}

const cookieOf = (req: Request, name: string): string | undefined => req.headers.get('cookie')?.split(/;\s*/).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1);
const bake = (req: Request, name: string, value: string, seconds: number): string =>
  `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${value ? seconds : 0}${origin(req).startsWith('https:') ? '; Secure' : ''}`;

function sessionOf(req: Request): Session | null {
  const raw = cookieOf(req, COOKIE);
  // Without a secret nobody can have a session, and the demo has to go on.
  return raw && env.secret ? unseal<Session>('session', raw) : null;
}
export const sessionCookie = (req: Request, session: Session | null): string => bake(req, COOKIE, session ? seal('session', session, MONTH_SECONDS) : '', MONTH_SECONDS);

/** Tied to the session it was seen in: taken to another one it is worth nothing. */
export const seenCookie = (req: Request, id: string, minutes: number): string => bake(req, SEEN, seal('seen', { id, at: Date.now() }, minutes * 60), minutes * 60);
const seenIn = (req: Request, { id }: Ticket): { at: number } | null => {
  const seen = unseal<{ id: string; at: number }>('seen', cookieOf(req, SEEN));
  return seen && id && seen.id === id ? seen : null;
};
/** What it was asked to sign, sealed, until it answers. */
const ASKED = 'helen_reto';
export const asked = (req: Request): string | undefined => cookieOf(req, ASKED);
export const askedCookie = (req: Request, value: string, seconds: number): string => bake(req, ASKED, value, seconds);

/** Nothing of his is left in this browser. */
export function forgotten(req: Request): Headers {
  const headers = new Headers({ 'set-cookie': sessionCookie(req, null) });
  if (cookieOf(req, SEEN)) headers.append('set-cookie', bake(req, SEEN, '', 0));
  return headers;
}

/** In her own database there is only one person: a server that does not say who it is lets nobody in. */
const isHis = (email?: string): boolean => (hasOwnDb() ? isHisAccount(email) : !env.email || email === env.email);

/** When the server is set up for one account, nobody else gets in, even with a valid one of their own. */
export function requireOwner(token: string): void {
  if (isHis(claims(token)?.email)) return;
  throw new ApiError(403, 'signed_out', env.ownerEmail ? 'Esta Helen es de otra cuenta.' : 'Falta HELEN_OWNER_EMAIL en el servidor: sin él no sé de quién es esta Helen.', { retry: false });
}

/** Recordatorios not answering is one thing; saying that the password is wrong, another. */
const isDown = (error: unknown): boolean => !(error instanceof ApiError) || error.status === 429 || error.status >= 500;

/** Something about his identity in her own database, if she has one. Coming in does not wait for it to go well. */
async function hers(job: (store: Store) => Promise<unknown>): Promise<void> {
  if (!hasOwnDb()) return;
  const store = ownStore();
  await store.load().then(() => job(store)).catch((error: unknown) => console.error('[helen] identidad:', redact(error instanceof Error ? error.message : 'unknown')));
}

/**
 * His address and his password, from the web or from one of his computers: the session they give, or null when his account
 * asks for a second step and there is no code yet. Both doors are tried at once. Recordatorios comes first while it
 * answers: it brings his tasks, asks for the second step and knows whether he has changed the password. Helen's own lets
 * him in when it does not.
 */
export async function signIn(email: string, password: string, code?: string): Promise<string | null> {
  // Whoever tries from many places at once is also only one account.
  limit('login', 40, 600);
  // Helen's own door first: Recordatorios is only an integration for tasks,
  // never the identity. Its outage must not lock him out or delay entry.
  const own = await ownLogin(email, password).catch((error: unknown) => {
    console.error('[helen] identidad propia:', redact(error instanceof Error ? error.message : 'unknown'));
    return null;
  });
  if (own && !code) return own;
  const token = await login(email, password, code).catch((error: unknown) => error);
  if (typeof token !== 'string') {
    if (token instanceof ApiError && token.extra.twoFactorRequired && !code) {
      await hers((store) => needTwoSteps(store, email));
      return null;
    }
    if (own && isDown(token)) return own;
    // Her door is the identity, and it can say why it did not open instead of
    // blaming Recordatorios: never seeded is not the same as a wrong password.
    if (!code && isDown(token) && isOwner(email)) {
      const seeded = await identitySeeded().catch(() => false);
      if (!seeded)
        throw new ApiError(
          503,
          'recordatorios',
          'Tu identidad de Helen aún no está sembrada y Recordatorios no responde, así que esta puerta no puede reconocerte todavía. Abre Helen donde ya estás dentro y, en Ajustes, Cuenta, guarda tu contraseña de Helen: desde entonces entrarás sin Recordatorios.',
          { retry: false },
        );
      throw new ApiError(401, 'signed_out', 'Correo o contraseña de Helen incorrectos.', { retry: false });
    }
    throw token;
  }
  // Another account of Recordatorios is somebody else: out before anything is written.
  requireOwner(token);
  // He has just proved this password, so the next time she can recognise him by herself. With a second step it is not enough.
  await hers((store) => seedIdentity(store, email, password)); // code or not: proven here, seeded for her own door
  return token;
}

/** Whether her own door is seeded, for Ajustes. Never the hash, never the password. */
export async function ownPasswordState(req: Request): Promise<{ seeded: boolean; fromServer: boolean; headers: Headers }> {
  const { store, headers } = await open(req);
  if (store.demo) throw new ApiError(401, 'signed_out', 'Entra con tu cuenta para ver tu contraseña de Helen.', { retry: false });
  return { seeded: await identitySeeded(), fromServer: Boolean(env.ownerPassword), headers };
}

/**
 * He is already inside, so this session is the proof: keep the hash of the
 * password he chooses for Helen, without asking Recordatorios anything.
 * This seeds her door the first time and changes it afterwards.
 */
export async function keepOwnPassword(req: Request, password: string): Promise<{ seeded: boolean; headers: Headers }> {
  const { store, headers } = await open(req);
  if (store.demo) throw new ApiError(401, 'signed_out', 'Entra con tu cuenta para guardar tu contraseña de Helen.', { retry: false });
  const email = sessionInfo(req).email;
  if (!email || !isOwner(email)) throw new ApiError(403, 'signed_out', 'Esta Helen es de otra cuenta.', { retry: false });
  if (!hasOwnDb()) throw new ApiError(503, 'internal', 'Helen no tiene base propia en este servidor, así que no puede guardar tu contraseña.', { retry: false });
  const own = ownStore();
  await own.load();
  const seeded = await seedOwnPassword(own, email, password);
  if (!seeded)
    throw new ApiError(409, 'internal', 'La contraseña de Helen la manda el servidor (HELEN_OWNER_PASSWORD): cámbiala allí y esta puerta la seguirá.', { retry: false });
  return { seeded, headers };
}

export interface Access {
  store: Store;
  /** To add to the answer: a renewed session. */
  headers: Headers;
}

/** In a conversation one message follows another: what he touches meanwhile in Recordatorios can wait this long to be seen. */
export const RECENT = 45_000;

export interface Visitor extends Access {
  store: Store;
  session: Session;
  /** What keeps him out, if anything does. */
  why: LockedWhy | null;
}

/** Who is at the door: his account and his data, whether or not he can come in yet. */
export async function knock(req: Request, maxAge = 0): Promise<Visitor> {
  const session = sessionOf(req);
  if (!session) throw new ApiError(401, 'signed_out', 'Entra con tu cuenta para seguir.', { retry: false });
  // Helen's own session: identity and her documents are hers; Recordatorios
  // only joins as tasks integration when a session for it exists, and its
  // outage degrades to «no tasks» instead of locking him out of Helen.
  const own = ownerClaims(session.token);
  if (!own) requireOwner(session.token);
  const remote = own ? null : new RemoteStore(session.token);
  const store: Store = own ? ownStore() : withOwnDb(remote, 'cookie');
  limit(`account ${store.accountId}`, 240, 60);
  await store.load(maxAge);
  const access = readAccess(store);
  if (isGone(access, session)) throw new ApiError(401, 'signed_out', 'Esta sesión se cerró desde otro sitio. Entra otra vez.', { retry: false });
  const seen = seenIn(req, session);
  const why = barrier(store, seen !== null);
  const headers = new Headers();
  if (remote?.renewed) headers.append('set-cookie', sessionCookie(req, { ...session, token: remote.token }));
  // While he uses her she stays open. Not with every request: a quarter of the time is soon enough.
  const { after = AFTER, faces } = access;
  if (!why && faces?.length && seen && Date.now() - seen.at > after * 15_000) headers.append('set-cookie', seenCookie(req, session.id!, after));
  return { store, headers, session, why };
}

/** His data, as recent as `maxAge` says. In a preview without a session, the demo in `sealed`. */
export async function open(req: Request, sealed?: unknown, timeZone?: string, maxAge = 0): Promise<Access> {
  if (!sessionOf(req) && env.demo) {
    limit(`demo ${clientIp(req)}`, 120, 600);
    return { store: new DemoStore(sealed, new Date(), safeTimeZone(timeZone)), headers: new Headers() };
  }
  const { store, headers, why } = await knock(req, maxAge);
  if (why) throw closed(why);
  return { store, headers };
}

/** `sessionInfo`, looking in his data to see whether she is open and whether Google is connected. */
export async function sessionStatus(req: Request): Promise<{ info: SessionInfo; headers: Headers }> {
  const info = sessionInfo(req);
  if (!info.signedIn) return { info, headers: new Headers() };
  try {
    const { store, headers, session, why } = await knock(req);
    const { faces, after = AFTER } = readAccess(store);
    if (faces?.length) info.lock = after;
    if (why) info.locked = why;
    else { info.features.google = googleState(new StoreDocs(store)); info.features.meross = merossReady(new StoreDocs(store)).ready; info.features.philips = philipsReady(new StoreDocs(store)).ready; }
    // The ones from before did not say which one they were.
    const { id = newId(), at = Date.now() } = session;
    if (!session.id) headers.append('set-cookie', sessionCookie(req, { token: session.token, id, at }));
    if (why !== 'todo') await visited(createContext(store), id, placeName(req.headers.get('user-agent')), at).catch(() => undefined);
    return { info, headers };
  } catch (error) {
    if (error instanceof ApiError && error.code === 'signed_out') return { info: sessionInfo(req, null), headers: new Headers() };
    // Who he is does not depend on his data loading.
    return { info, headers: new Headers() };
  }
}

/** He has just given his password: a session of its own, and he hears about it wherever else he is. */
export async function enter(req: Request, token: string): Promise<{ info: SessionInfo; headers: Headers }> {
  if (!ownerClaims(token)) requireOwner(token);
  const session = { token, id: newId(), at: Date.now() };
  const info = sessionInfo(req, token);
  const headers = new Headers({ 'set-cookie': sessionCookie(req, session) });
  try {
    const store: Store = ownerClaims(token) ? ownStore() : withOwnDb(new RemoteStore(token), 'cookie');
    await store.load();
    const { faces, after = AFTER } = readAccess(store);
    if (faces?.length) {
      info.lock = after;
      headers.append('set-cookie', seenCookie(req, session.id, after));
    }
    const why = barrier(store, true);
    if (why) info.locked = why;
    await cameIn(createContext(store), session.id, placeName(req.headers.get('user-agent')), session.at);
  } catch (error) {
    // He is in all the same: what fails here is only the note of it.
    console.error('[helen] sign in:', redact(error instanceof Error ? error.message : 'unknown'));
  }
  return { info, headers };
}

/** Out of this browser: a copy of its cookie is worth nothing either. */
export async function leave(req: Request): Promise<{ info: SessionInfo; headers: Headers }> {
  const id = sessionOf(req)?.id;
  // He leaves even if his account does not answer.
  if (id) await knock(req).then(({ store }) => closePlace(createContext(store), id)).catch(() => undefined);
  return { info: sessionInfo(req, null), headers: forgotten(req) };
}

/** The same session with a cookie of now, when all the ones from before have stopped working. */
export const again = (req: Request, { token, id }: Session): string => sessionCookie(req, { token, id: id ?? newId(), at: Date.now() });

export function sessionInfo(req: Request, signedInWith: string | null = sessionOf(req)?.token ?? null): SessionInfo {
  const who = signedInWith ? (ownerClaims(signedInWith) ?? claims(signedInWith)) : null;
  const signedIn = Boolean(who) && (Boolean(ownerClaims(signedInWith!)) || isHis(who!.email));
  return {
    signedIn,
    ...(signedIn ? { email: who!.email } : {}),
    name: env.name,
    demo: !signedIn && env.demo,
    features: {
      model: mainModel(),
      recordatorios: true,
      channels: env.channels,
      telegram: Boolean(env.telegramToken && env.telegramOwner),
      alexa: env.alexaSkills.length > 0,
      google: env.googleClient ? 'ready' : 'off',
      meross: merossReady().ready,
      philips: false,
      calls: callsEnabled(),
      live: Boolean(env.geminiKey),
    },
  };
}
