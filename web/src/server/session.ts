/** Who is asking: his Recordatorios session in a sealed cookie, or the demo that travels in the browser. */
import type { SessionInfo } from '../lib/contract.ts';
import { seal, unseal } from './crypto.ts';
import { StoreDocs } from './docs.ts';
import { DemoStore } from './demo.ts';
import { env } from './env.ts';
import { mainModel } from './gemini.ts';
import { callsEnabled } from './gestiones/index.ts';
import { NO_GOOGLE } from './google/auth.ts';
import { ApiError, clientIp, limit, origin } from './http.ts';
import { claims, RemoteStore, type Store } from './recordatorios.ts';
import { safeTimeZone } from './time.ts';

const COOKIE = 'helen';
const MONTH_SECONDS = 30 * 86_400;

function cookieToken(req: Request): string | null {
  const raw = req.headers.get('cookie')?.split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  // Without a secret nobody can have a session, and the demo has to go on.
  return raw && env.secret ? (unseal<{ token: string }>('session', raw)?.token ?? null) : null;
}

export function sessionCookie(req: Request, token: string | null): string {
  const secure = origin(req).startsWith('https:') ? '; Secure' : '';
  return `${COOKIE}=${token ? seal('session', { token }, MONTH_SECONDS) : ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? MONTH_SECONDS : 0}${secure}`;
}

/** `sessionInfo`, looking in his data to see whether Google is connected. */
export async function sessionStatus(req: Request): Promise<SessionInfo> {
  const info = sessionInfo(req);
  if (!info.signedIn || info.features.google === 'off') return info;
  try {
    const { store } = await open(req);
    if (new StoreDocs(store).read('google', NO_GOOGLE).refresh) info.features.google = 'connected';
  } catch {
    // Who he is does not depend on his data loading.
  }
  return info;
}

/** When the server is set up for one account, nobody else gets in, even with a valid one of their own. */
export function requireOwner(token: string): void {
  if (env.email && claims(token)?.email !== env.email) throw new ApiError(403, 'signed_out', 'Esta Helen es de otra cuenta.', { retry: false });
}

export interface Access {
  store: Store;
  /** To add to the answer: a renewed session. */
  headers: Record<string, string>;
}

/** In a conversation one message follows another: what he touches meanwhile in Recordatorios can wait this long to be seen. */
export const RECENT = 45_000;

/** His account, without reading his data: for what only needs to know who he is. */
export function account(req: Request): RemoteStore {
  const token = cookieToken(req);
  if (!token) throw new ApiError(401, 'signed_out', 'Entra con tu cuenta para seguir.', { retry: false });
  requireOwner(token);
  const store = new RemoteStore(token);
  limit(`account ${store.accountId}`, 240, 60);
  return store;
}
export const renewal = (req: Request, store: RemoteStore): Record<string, string> => (store.renewed ? { 'set-cookie': sessionCookie(req, store.token) } : {});

/** His data, as recent as `maxAge` says. In a preview without a session, the demo in `sealed`. */
export async function open(req: Request, sealed?: unknown, timeZone?: string, maxAge = 0): Promise<Access> {
  if (!cookieToken(req) && env.demo) {
    limit(`demo ${clientIp(req)}`, 120, 600);
    return { store: new DemoStore(sealed, new Date(), safeTimeZone(timeZone)), headers: {} };
  }
  const store = account(req);
  await store.load(maxAge);
  return { store, headers: renewal(req, store) };
}

export function sessionInfo(req: Request, signedInWith: string | null = cookieToken(req)): SessionInfo {
  const who = signedInWith ? claims(signedInWith) : null;
  const signedIn = Boolean(who) && (!env.email || who!.email === env.email);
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
      calls: callsEnabled(),
      live: Boolean(env.geminiKey),
    },
  };
}
