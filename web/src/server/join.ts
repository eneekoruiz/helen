/**
 * Two versions of one document that grew apart: the one he had in Recordatorios, and the one that was born in her own
 * database while his could not be read. Both are his, so nothing of either is dropped: what is in lists is put together
 * and, where both speak of the same thing, the later one counts unless it only says what a new document starts with.
 *
 * It runs once for each document, the day Recordatorios is back (`SplitStore.adopt`).
 */
import { canonical } from './crypto.ts';
import { NO_CHAT } from './docs.ts';
import { NO_STUDY } from './extras/study.ts';
import type { Key } from './keys.ts';
import { NO_MONEY } from './money.ts';
import { FACTORY } from './settings.ts';
import type { DocName } from './tool.ts';
import { NO_UNI } from './uni.ts';

type Doc = Record<string, any>;
type Both = (was: any, is: any, start?: any) => any;
const isDoc = (value: unknown): value is Doc => typeof value === 'object' && value !== null && !Array.isArray(value);

/** What a new one says before he has touched it, in the documents where that is more than nothing. */
const STARTS: Partial<Record<DocName, Doc>> = { chat: NO_CHAT, grades: NO_UNI, money: NO_MONEY, settings: FACTORY, study: NO_STUDY };

/** What makes two things in a list the same one when they have no id. Without any of these, only saying the same does. */
const NAMES = ['card', 'key', 'account', 'taskId', 'barcode', 'email', 'shop', 'topic', 'what', 'brand', 'name', 'day', 'theme'];
function nameOf(item: unknown): string {
  if (!isDoc(item)) return canonical(item);
  if (item.id !== undefined) return String(item.id);
  const names = NAMES.filter((name) => item[name] !== undefined);
  return canonical(names.length ? names.map((name) => [name, item[name]]) : item);
}

/** Field by field. `start`: what each one says in a new document. */
function mix(was: Doc, is: Doc, start: Doc = {}, both: Both = (_, now) => now): Doc {
  const out = { ...was };
  for (const [field, now] of Object.entries(is))
    if (was[field] === undefined) out[field] = now;
    else if (now !== undefined && now !== '' && canonical(now) !== canonical(start[field])) out[field] = both(was[field], now, start[field]);
  return out;
}

/** The ones from before first. */
function union(was: any[], is: any[], start: any[] = [], both: Both = mix): any[] {
  const out = [...was];
  const places = new Map(was.map((item, i) => [nameOf(item), i]));
  for (const item of is) {
    const name = nameOf(item);
    const place = places.get(name);
    if (place === undefined) out.push(item);
    else if (isDoc(item)) out[place] = both(out[place], item, start.find((one) => nameOf(one) === name));
  }
  return out;
}

const whole: Both = (was, is, start) => (Array.isArray(was) && Array.isArray(is) ? union(was, is, start) : isDoc(was) && isDoc(is) ? mix(was, is, start) : is);

/** Hers began to count at zero: what each one counted is added up. */
const plus: Both = (was: Doc, is: Doc) => Object.fromEntries(Object.entries({ ...was, ...is }).map(([field, value]) => [field, typeof value === 'number' ? (was[field] ?? 0) + (is[field] ?? 0) : value]));

/** Both began to number at one: hers go on from where the others had got to. */
function numbered(was: Doc, is: Doc): Doc {
  const from = (was.next ?? 1) - 1;
  return { ...is, next: (is.next ?? 1) + from, list: (is.list ?? []).map((one: Doc) => ({ ...one, n: one.n + from })) };
}

/**
 * A key that was written down while the real list could not be read is only a stand-in: what it may do, and whether it is
 * still one of his, is what the real one says. The same for the ones that have renewed it.
 */
function keys(was: Key[], is: Key[]): Key[] {
  const out = new Map(was.map((key) => [key.id, key]));
  const real = new Map<string, Key | undefined>();
  for (const key of is) {
    if (!key.seeded && !real.has(key.renewedFrom ?? '')) {
      out.set(key.id, key);
      continue;
    }
    const his = key.seeded ? was.find(({ id }) => id === key.id) : real.get(key.renewedFrom!);
    real.set(key.id, his);
    if (!his) continue;
    const { lastUsedAt = his.lastUsedAt, usage = his.usage, revokedAt = his.revokedAt, replacedBy = his.replacedBy, graceUntil = his.graceUntil } = key;
    out.set(key.id, key.seeded ? { ...his, lastUsedAt, usage, revokedAt, replacedBy, graceUntil } : { ...key, scopes: key.scopes?.filter((scope) => his.scopes?.includes(scope)), revokedAt: his.revokedAt ?? key.revokedAt });
  }
  return [...out.values()];
}

/** The ones where adding up is not enough. `all` is what adding up gives. */
const APART: Partial<Record<DocName, (was: Doc, is: Doc, all: Doc) => Doc>> = {
  chat: (was, is, all) => ({
    ...all,
    ...(was.summary && is.summary ? { summary: `${was.summary}\n${is.summary}` } : {}),
    usage: { ...all.usage, history: union(was.usage?.history ?? [], is.usage?.history ?? []) },
  }),
  cuerpo: (was, is, all) => ({ ...all, water: union(was.water ?? [], is.water ?? [], [], plus) }),
  permisos: (was, is, all) => ({ ...all, days: union(was.days ?? [], is.days ?? [], [], plus) }),
  equipo: (was, is, all) => ({ ...all, topics: mix(was.topics ?? {}, is.topics ?? {}, {}, plus) }),
  quiz: (was, is, all) => ({ ...all, stats: mix(was.stats ?? {}, is.stats ?? {}, {}, plus) }),
  spots: (was, is, all) => ({ ...all, learned: mix(was.learned ?? {}, is.learned ?? {}, {}, plus) }),
  ideasb: (was, is, all) => ({ ...all, habitMoments: mix(was.habitMoments ?? {}, is.habitMoments ?? {}, {}, union) }),
  // Turning one on takes it out of the ones that are off, and the other way round.
  switches: (_, is, all) => ({ off: (all.off ?? []).filter((id: string) => !is.on?.includes(id)), on: (all.on ?? []).filter((id: string) => !is.off?.includes(id)) }),
  // One that has reported since then is connected, whatever the old list of the ones he removed says.
  pc: (was, is, all) => ({
    ...all,
    left: (all.left ?? []).filter((id: string) => !is.devices?.[id]),
    devices: mix(was.devices ?? {}, is.devices ?? {}, {}, mix),
  }),
  // Two main accounts: the one he had goes on being it, and the one he has connected since goes with the others.
  google(was, is, all) {
    if (!was.email || !is.email || was.email === is.email) return all;
    const { client: _client, others = [], sent = [], ...account } = is;
    return { ...was, others: union(was.others ?? [], [account, ...others]), sent: union(was.sent ?? [], sent) };
  },
  // Another connection has another key: what was locked for the one before cannot be opened by anybody.
  vault: (was, is, all) => (was.link && is.link && was.link.print !== is.link.print ? is : all),
  devices: (was, is) => ({ devices: keys(was.devices ?? [], is.devices ?? []) }),
};

export function joinDocs(name: DocName, was: Doc, hers: Doc): Doc {
  if (canonical(was) === canonical(hers)) return hers;
  const is = name === 'failures' || name === 'suggestions' ? numbered(was, hers) : hers;
  const all = mix(was, is, STARTS[name], whole);
  return APART[name]?.(was, is, all) ?? all;
}
