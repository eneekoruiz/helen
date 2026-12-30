/**
 * The way in without a key to copy, for Muse or any other assistant that speaks MCP: it brings him here, he taps
 * «Permitir» and it gets one of its own. It is what the specification of MCP asks for: OAuth 2.1 with PKCE, clients
 * without a secret that register themselves, and two addresses under `.well-known` that say where everything is.
 *
 * Nothing is kept for it. The id of a client is what it registered, sealed; and what it ends up with is a key like the
 * ones of Ajustes, with the permissions he ticked, that is in the same list and is taken away in the same place.
 */
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { MAY, scopesOf } from '../lib/permisosIA.ts';
import { auditJob } from './agentJobs.ts';
import { agentV2Routes } from './agentV2.ts';
import { leave, take } from './calm.ts';
import { createContext } from './context.ts';
import { newId, same, seal, unseal } from './crypto.ts';
import { env } from './env.ts';
import { ApiError, clientIp, json, limit, origin, readBytes, readJson, requireSameOrigin, route } from './http.ts';
import { ownerClaims, ownerToken } from './identity.ts';
import { AGENT_SCOPES, createAgentKey, keyEnds, listKeys, readAgentKey, type AgentScope } from './keys.ts';
import { ownStore } from './ownStore.ts';
import { agentStore } from './recordatorios.ts';
import { open, requireOwner } from './session.ts';
import { DAY, MINUTE } from './time.ts';

const YEARS = 10 * 365 * 86_400;
/** From his tap until it comes for the key. */
const CODE_LIFE = 5 * MINUTE;
/** It is told to come back before the session inside the key ends, with days to spare. */
const FRESH = 20 * DAY;

interface Client {
  name: string;
  back: string[];
}
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Where a client may ask for him to be sent back to: the web over https, or a program in the same computer. */
export function backTo(text: string): URL | null {
  if (text.length > 500 || !URL.canParse(text)) return null;
  const url = new URL(text);
  const fine = url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname));
  return fine && !url.username && !url.password && !text.includes('#') ? url : null;
}

/** The same address, to the letter. A program of the computer opens a different port each time. */
function known(client: Client, wanted: string): URL | null {
  const url = backTo(wanted);
  if (!url) return null;
  if (client.back.includes(wanted)) return url;
  const plain = (one: URL) => `${one.protocol}//${one.hostname}${one.pathname}${one.search}`;
  return LOOPBACK.has(url.hostname) && client.back.some((one) => plain(new URL(one)) === plain(url)) ? url : null;
}

const resource = (req: Request) => `${origin(req)}/api/mcp`;
/** What a 401 of the MCP door adds, so that whoever comes without a key finds the way to get one. */
export const challenge = (req: Request): string => `Bearer realm="Helen", resource_metadata="${origin(req)}/.well-known/oauth-protected-resource/api/mcp"`;

/** An error as these protocols write it. */
const no = (error: string, why: string, status = 400): Response => json({ error, error_description: why }, { status });

export const oauthRoutes = {
  /** /.well-known/oauth-protected-resource */
  resource: route((req) => json({ resource: resource(req), authorization_servers: [origin(req)], bearer_methods_supported: ['header'], resource_name: 'Helen' })),

  /** /.well-known/oauth-authorization-server */
  server: route((req) => {
    const here = origin(req);
    return json({
      issuer: here,
      authorization_endpoint: `${here}/permiso`,
      token_endpoint: `${here}/api/oauth/token`,
      registration_endpoint: `${here}/api/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      authorization_response_iss_parameter_supported: true,
    });
  }),

  /** POST /api/oauth/register: a client says who it is. Being known gives it nothing: he still has to say yes. */
  register: route(async (req) => {
    limit(`oauth register ${clientIp(req)}`, 20, 600);
    const given = await readJson(req, z.object({ client_name: z.string().max(200).optional(), redirect_uris: z.array(z.string().max(500)).min(1).max(5) }).loose(), 8192).catch(() => null);
    if (!given) return no('invalid_client_metadata', 'redirect_uris: entre una y cinco direcciones.');
    const hosts = given.redirect_uris.map(backTo);
    if (hosts.some((one) => !one)) return no('invalid_redirect_uri', 'Solo https, o http en el propio ordenador.');
    const name = (given.client_name ?? '').replace(/[^\p{L}\p{N} .,()&+-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40) || hosts[0]!.hostname;
    return json(
      {
        client_id: seal('oauth-client', { name, back: given.redirect_uris } satisfies Client, YEARS),
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: name,
        redirect_uris: given.redirect_uris,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      },
      { status: 201 },
    );
  }),

  /** GET /api/oauth/authorize: who is asking and where he goes back to, for the page he reads it in. */
  asking: route(async (req) => {
    await open(req);
    const { name, url } = request(Object.fromEntries(new URL(req.url).searchParams));
    return json({ name, host: url.host, here: LOOPBACK.has(url.hostname) });
  }),

  /** POST /api/oauth/authorize: his tap, from the page and with his session. Answers where to send him. */
  allow: route(async (req) => {
    requireSameOrigin(req);
    const body = await readJson(req, z.object({ ask: z.record(z.string().max(40), z.string().max(4000)), may: z.array(z.enum(MAY.map(({ id }) => id) as [string, ...string[]])).max(MAY.length).optional() }), 16_000);
    const { store, headers } = await open(req);
    if (store.demo) throw new ApiError(401, 'signed_out', 'Entra con tu cuenta para conectarla.', { retry: false });
    const { ask, name, url } = request(body.ask);
    limit(`oauth allow ${store.accountId}`, 20, 600);
    if (ask.state) url.searchParams.set('state', ask.state);
    url.searchParams.set('iss', origin(req));
    if (!body.may) url.searchParams.set('error', 'access_denied');
    else {
      const code = randomBytes(32).toString('base64url');
      const scopes = scopesOf(new Set(body.may)).filter((scope): scope is AgentScope => (AGENT_SCOPES as readonly string[]).includes(scope));
      await leave(`oauth ${code}`, { client: ask.client_id, back: ask.redirect_uri, challenge: ask.code_challenge, name, scopes, token: ('token' in store && String(store.token)) || ownerToken(env.ownerEmail!), until: Date.now() + CODE_LIFE } satisfies Granted);
      url.searchParams.set('code', code);
    }
    return json({ to: url.href }, { headers });
  }),

  /** POST /api/oauth/token: the code for a key, or a key for the next one. */
  token: route(async (req) => {
    limit(`oauth token ${clientIp(req)}`, 60, 600);
    const text = new TextDecoder().decode(await readBytes(req, 16_000));
    const form = new URLSearchParams(text);
    const kind = form.get('grant_type');
    if (kind === 'refresh_token') return renewed(req, form.get('refresh_token') ?? '');
    if (kind !== 'authorization_code') return no('unsupported_grant_type', 'Solo authorization_code y refresh_token.');
    // It is good once, whatever comes with it.
    const found = await take<Granted>(`oauth ${form.get('code') ?? ''}`);
    const print = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
    if (!found || found.until < Date.now() || found.client !== form.get('client_id') || (form.has('redirect_uri') && form.get('redirect_uri') !== found.back) || !same(found.challenge, print))
      return no('invalid_grant', 'Ese permiso ya no vale. Hay que pedirlo otra vez.');
    const own = ownerClaims(found.token);
    if (!own) requireOwner(found.token);
    const store = own ? ownStore() : await agentStore(found.token);
    await store.load();
    const ctx = createContext(store);
    const key = await createAgentKey(ctx, found.name, { scopes: found.scopes, expiresDays: 90, dailyBudget: 50 });
    await auditJob(ctx.docs, 'eneko', 'agent-key:allowed', true, ctx.now, readAgentKey(key) ?? newId());
    return given(key, lasts(keyEnds(listKeys(ctx.docs).find(({ id }) => id === readAgentKey(key))!)));
  }),
};

interface Granted {
  client: string;
  back: string;
  challenge: string;
  name: string;
  scopes: AgentScope[];
  token: string;
  until: number;
}

const wanted = z.object({
  response_type: z.literal('code'),
  client_id: z.string().max(4000),
  redirect_uri: z.string().max(500),
  code_challenge: z.string().regex(/^[\w-]{43}$/),
  code_challenge_method: z.literal('S256'),
  state: z.string().max(2000).optional(),
});

/** What a client asks for, once it is known that it is well asked and by whom. Otherwise he is not sent anywhere. */
function request(params: Record<string, string>): { ask: z.infer<typeof wanted>; name: string; url: URL } {
  const bad = (message: string) => new ApiError(400, 'internal', message, { retry: false });
  const ask = wanted.safeParse(params);
  if (!ask.success) throw bad('Este enlace no está completo. Pídele a la otra asistente que empiece otra vez.');
  const client = unseal<Client>('oauth-client', ask.data.client_id);
  const url = client && known(client, ask.data.redirect_uri);
  if (!client || !url) throw bad('No reconozco a quien pide entrar. Pídele que empiece otra vez.');
  return { ask: ask.data, name: client.name, url };
}

/** How long it has to use this one before coming back for another. */
const lasts = (...ends: Array<string | undefined>): number => Math.min(FRESH, ...ends.map((at) => (at ? Date.parse(at) - Date.now() - 3 * DAY : Infinity)));
const given = (key: string, ms: number): Response => json({ access_token: key, token_type: 'Bearer', expires_in: Math.max(60, Math.floor(ms / 1000)), refresh_token: key, scope: 'helen' }, { headers: { pragma: 'no-cache' } });

/** The same renewal as with a key made by hand, with its limits: same permissions or fewer, and he can stop it. */
async function renewed(req: Request, key: string): Promise<Response> {
  const reply = await agentV2Routes.renewKey(new Request(req.url, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: '{}' }), undefined);
  const body = (await reply.json()) as { token?: string; key?: { expiresAt?: string; serviceExpiresAt?: string }; retryAfter?: string };
  if (reply.ok && body.token) return given(body.token, lasts(body.key?.expiresAt, body.key?.serviceExpiresAt));
  // Too soon for another: the one it has goes on working until then.
  if (reply.status === 429 && body.retryAfter) return given(key, Date.parse(body.retryAfter) - Date.now());
  if (reply.status >= 500 && reply.status !== 503) return no('temporarily_unavailable', 'Prueba en un momento.', 503);
  return no('invalid_grant', 'Ese permiso ya no se puede renovar. Hay que pedirlo otra vez.');
}
