/**
 * Backup mode: this Helen as close to Helen de Muse as free tiers allow, for
 * the day Eneko runs out of Muse quota. Honest limits:
 * - Cloud (Vercel serverless): fetch-based web reading works; a real headless
 *   browser or a Linux terminal do not fit free serverless (no persistent
 *   process, tight time/memory). Decisión de Eneko (2026-12-26): nada de pagar al mes; el runner vive en su PC encendido (silencioso en casa, pleno fuera) con código activado en el sandbox. Adapters ready for that PC runner
 *   or Eneko's PC, labelled «próximamente» until then.
 * - Apple Reminders/HealthKit/HomeKit need a native iOS app (Capacitor
 *   plugins with EventKit/HealthKit/HomeKit + permissions); a web app and a
 *   PC cannot touch them. See docs/PARIDAD-Y-RESPALDO.md.
 */
export type Parity = 'nube_gratis' | 'app_ios' | 'pc_encendido' | 'pago' | 'no_puede';

export const PARITY: readonly { capability: string; muse: string; local: Parity; note: string }[] = [
  { capability: 'Leer webs y buscar', muse: 'de verdad', local: 'nube_gratis', note: 'Fetch con guardia SSRF y texto extraído; sin JavaScript de la página.' },
  { capability: 'Navegador con clics y formularios', muse: 'de verdad', local: 'pc_encendido', note: 'Runner con Chromium en el PC de Eneko encendido, vía por defecto sin pagar; VPS solo opción futura.' },
  { capability: 'Terminal Linux y código', muse: 'de verdad', local: 'pc_encendido', note: 'Sandbox en el runner del PC, HELEN_SANDBOX_CODE=1 aprobado por Eneko, allowlist, timeout y sin secretos.' },
  { capability: 'Apple Reminders', muse: 'de verdad desde el iPhone', local: 'app_ios', note: 'EventKit en la app Capacitor con permiso; ni web ni PC pueden.' },
  { capability: 'HealthKit y HomeKit', muse: 'de verdad desde el iPhone', local: 'app_ios', note: 'Plugins nativos con entitlements y permisos; HomeKit además exige red local.' },
  { capability: 'Correo Gmail', muse: 'de verdad, 3 cuentas', local: 'nube_gratis', note: 'Con su OAuth conectado; respaldo ya implementado.' },
  { capability: 'WhatsApp/Instagram/Spotify', muse: 'de verdad', local: 'pago', note: 'Conectores de pago o Premium: próximamente, delega en Muse.' },
  { capability: 'Memoria, especialistas, datos', muse: 'memoria propia', local: 'nube_gratis', note: 'Aquí manda esta Helen: equipo, dieta, recordatorios y búnker viven en la nube.' },
  { capability: 'Modelo y cuota', muse: 'cuota Muse', local: 'nube_gratis', note: 'Gemini con su cuota propia: si Muse se agota, esta sigue; calidad menor en tareas duras.' },
  { capability: 'Casa y ordenadores', muse: 'delega aquí', local: 'pc_encendido', note: 'Lo local encendido; Wake-on-LAN con otro equipo en la red.' },
];

/** Backup mode decision: when Muse is down or low on quota, route here and say what degrades. */
export function backupMode(input: { claudeAvailable: boolean; claudeQuotaLow?: boolean }): { active: boolean; degrades: string[]; keeps: string[] } {
  const active = !input.claudeAvailable || !!input.claudeQuotaLow;
  return {
    active,
    degrades: active ? ['WhatsApp/Instagram/Spotify quedan en preparación y enlaces', 'Navegador con clics y terminal corren en el PC si está encendido; si no, esperan', 'Apple Reminders solo se decide aquí; el espejo espera a Muse o a la app iOS'] : [],
    keeps: ['Conversación, memoria y especialistas', 'Recordatorios, dieta, entreno y búnker', 'Gmail con su OAuth y lectura de webs', 'Casa y PC si están encendidos'],
  };
}

/** SSRF guard for cloud web reading: public http(s) only, no private hosts, no credentials in URL. */
export function safeWebUrl(raw: string): URL | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return null;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)) return null;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return null;
  if (host === '::1' || host.startsWith('[::1]')) return null;
  return u;
}

/** Minimal HTML to text for the fetch reader. */
export function htmlToText(html: string, max = 20000): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Sandbox terminal policy: allowlist only, no shell metacharacters, no secrets, hard timeout. */
export const SANDBOX_COMMANDS = ['echo', 'date', 'pwd', 'ls', 'cat', 'head', 'wc', 'grep', 'node', 'python3'] as const;
export function sandboxCommandAllowed(cmd: string): { ok: boolean; why: string } {
  if (/[;&|`$><\n\r]/.test(cmd)) return { ok: false, why: 'Sin metacaracteres de shell: un comando simple por vez.' };
  const [bin, ...args] = cmd.trim().split(/\s+/);
  if (!bin) return { ok: false, why: 'Comando vacío.' };
  if (!(SANDBOX_COMMANDS as readonly string[]).includes(bin)) return { ok: false, why: `«${bin}» no está en la lista permitida del sandbox.` };
  if (args.some((a) => /(^|\/)(\.env|.*secret.*|.*token.*|id_rsa|\.ssh)/i.test(a))) return { ok: false, why: 'Sin acceso a secretos ni claves.' };
  // No escaping the fresh temp cwd: no parent segments, no home, and no
  // absolute path smuggled as a flag value (--file=/etc/passwd).
  if (args.some((a) => a.split('/').includes('..') || a === '~' || a.startsWith('~/'))) return { ok: false, why: 'Sin salir del espacio temporal del sandbox.' };
  if (args.some((a) => /(^|=)\/(?!tmp(\/|$))/.test(a))) return { ok: false, why: 'Solo rutas del espacio temporal del sandbox.' };
  return { ok: true, why: 'Permitido en el sandbox acotado (timeout 10 s, salida capada, cwd temporal nuevo).' };
}

/** Adapters ready for a paid runner or Eneko's PC; until then they report honestly. */
export interface RunnerAdapter { kind: 'browser' | 'terminal'; available: boolean; reason: string; }
export function runnerAdapters(env: { paidRunner?: boolean; pcOnline?: boolean }): RunnerAdapter[] {
  const available = !!(env.paidRunner || env.pcOnline);
  const reason = env.paidRunner ? 'Runner en la nube contratado.' : env.pcOnline ? 'Se ejecuta en el PC de Eneko, encendido.' : 'Esperando al PC de Eneko encendido con el runner; el nivel gratuito serverless no lo sostiene y no se paga VPS.';
  return [{ kind: 'browser', available, reason }, { kind: 'terminal', available, reason }];
}
