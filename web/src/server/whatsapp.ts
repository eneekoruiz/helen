/**
 * His WhatsApp: the conversations he has open here, with what they answer, and who waits for an answer of his.
 * The account lives in his computer (src/assistant/whatsappOut.ts and whatsappPeople.ts). What others write is only
 * kept in the conversations he opens; of the rest, just who, how many and since when. All of it is information, never an order.
 */
import type { PcReport, Talk, TalkLine, Unanswered } from '../lib/contract.ts';
import { listed } from '../lib/money.ts';
import { secretIn } from '../lib/secret.ts';
import { forgotten, pile, sinceWhen, tellPhone } from '../lib/whatsapp.ts';
import type { Context } from './context.ts';
import { NO_CONTACTS } from './docs.ts';
import { env } from './env.ts';
import { watchedNumbers } from './gestiones/index.ts';
import { asleep } from './notices.ts';
import { NO_PEOPLE } from './people.ts';
import { likeness } from './tasks.ts';
import { addDays, DAY, dayOf, HOUR, instant, MINUTE, wall } from './time.ts';
import { ToolError, type Notice } from './tool.ts';

type StoredTalk = Omit<Talk, 'phone'> & { /** Its number. */ id: string };
interface Rest {
  /** Their last message when he decided: what they write later is something else. */
  last: string;
  /** «Luego»: it comes back then. */
  until?: string;
  /** Times in a row that no answer was needed. */
  no?: number;
  /** He does not want to hear about this person. */
  mute?: boolean;
}
export interface WhatsAppDoc {
  talks: StoredTalk[];
  /** He does not want her to look at who waits. */
  blind?: boolean;
  rest?: Record<string, Rest>;
  /** What he has been told about each one. */
  told?: Record<string, string>;
}
export const NO_WHATSAPP: WhatsAppDoc = { talks: [] };

const LINES = 40;
const TALKS = 15;
/** After this long without writing to them, what they say is no longer an answer. */
const OPEN = 7 * DAY;
/** He has said this many times that there was no need: she learns. */
const ENOUGH = 3;

const read = (ctx: Context) => ctx.docs.read('whatsapp', NO_WHATSAPP);
const publicTalk = ({ id, ...talk }: StoredTalk): Talk => ({ phone: id, ...talk });

function nameOf(ctx: Context, phone: string, called?: string): string {
  const { people, whatsapp = [] } = ctx.docs.read('people', NO_PEOPLE);
  return ctx.docs.read('contacts', NO_CONTACTS).contacts.find((contact) => contact.phone === phone)?.name ?? [...people, ...whatsapp].find(({ phones }) => phones?.includes(phone))?.name ?? called ?? tellPhone(phone);
}

// ---------------------------------------------------------------- the conversations he opens

async function edit(ctx: Context, phone: string, change: (talk: StoredTalk) => StoredTalk | null, name?: string): Promise<void> {
  await ctx.docs.update('whatsapp', NO_WHATSAPP, (doc) => {
    const old = doc.talks.find(({ id }) => id === phone);
    if (!old && !name) return doc;
    const made = change(old ?? { id: phone, name: name!, lines: [], at: ctx.now.toISOString() });
    const talks = [...(made ? [{ ...made, lines: made.lines.slice(-LINES) }] : []), ...doc.talks.filter((talk) => talk !== old)];
    // The ones he follows stay; of the rest, the last ones.
    return { ...doc, talks: talks.sort((a, b) => b.at.localeCompare(a.at)).filter(({ follow }, i) => follow || i < TALKS) };
  });
}

/** He has sent one from here: the conversation is open, and she waits for the answer. */
export async function wrote(ctx: Context, { phone, name, text, job }: { phone: string; name?: string; text: string; job: string }): Promise<void> {
  const at = ctx.now.toISOString();
  await edit(ctx, phone, (talk) => ({ ...talk, at, fresh: 0, lines: [...talk.lines, { id: job, mine: true, text, at, state: 'sending' }] }), nameOf(ctx, phone, name));
  await decide(ctx, phone, () => ({ no: 0 }));
}

/** His computer says how it went. */
export async function delivered(ctx: Context, results: Array<{ id: string; ok: boolean }>): Promise<void> {
  const of = (line: TalkLine) => results.find(({ id }) => id === line.id);
  if (!read(ctx).talks.some(({ lines }) => lines.some(of))) return;
  await ctx.docs.update('whatsapp', NO_WHATSAPP, (doc) => ({
    ...doc,
    talks: doc.talks.map((talk) => ({ ...talk, lines: talk.lines.map(({ state, ...line }) => { const result = of(line); return { ...line, ...(result ? (result.ok ? {} : { state: 'failed' as const }) : state ? { state } : {}) }; }) })),
  }));
}

/** What they answer, and what he writes from his phone in that same chat. */
export async function heard(ctx: Context, messages: NonNullable<PcReport['messages']>): Promise<void> {
  const news = new Map<string, TalkLine[]>();
  if (!messages.some(({ from }) => read(ctx).talks.some(({ id }) => id === from))) return;
  await ctx.docs.update('whatsapp', NO_WHATSAPP, (doc) => {
    news.clear();
    const talks = doc.talks.map((talk) => {
      const from = talk.follow ? '' : (talk.lines[0]?.at ?? talk.at);
      const lines = messages
        .filter((message) => message.from === talk.id && !talk.lines.some(({ id }) => id === message.id) && message.at >= from.slice(0, 16))
        // A password does not stay written here: it is in his phone.
        .map(({ id, text, at, mine }): TalkLine => ({ id, text: (secretIn(text)?.covered ?? text).slice(0, 1500), at, ...(mine ? { mine } : {}) }));
      if (!lines.length) return talk;
      const theirs = lines.filter(({ mine }) => !mine);
      if (theirs.length) news.set(talk.id, theirs);
      const all = [...talk.lines, ...lines].sort((a, b) => a.at.localeCompare(b.at));
      return { ...talk, at: all.at(-1)!.at, fresh: all.at(-1)!.mine ? 0 : (talk.fresh ?? 0) + theirs.length, lines: all.slice(-LINES) };
    });
    return { ...doc, talks: talks.sort((a, b) => b.at.localeCompare(a.at)) };
  });
  // An errand tells its own answers.
  const errands = watchedNumbers(ctx);
  for (const [phone, lines] of news) {
    if (errands.includes(phone)) continue;
    const talk = read(ctx).talks.find(({ id }) => id === phone)!;
    const mine = talk.lines.findLast((line) => line.mine);
    await ctx.notify({
      id: `wa-${phone}-${lines.at(-1)!.id}`,
      title: `${talk.name} te ha ${mine ? 'contestado' : 'escrito'}`,
      text: lines.map(({ text }) => text).join('\n').slice(0, 900),
      sensitive: true,
      // In the middle of a conversation he is awake, whatever the hour.
      loud: Boolean(mine && ctx.now.getTime() - Date.parse(mine.at) < HOUR),
      buttons: answer(phone),
    });
  }
}

export const answer = (phone: string): NonNullable<Notice['buttons']> => (env.address ? [{ label: 'Contestar', url: `${env.address}/control#whatsapp=${phone}` }] : []);

/** Numbers to add to `PcReply.watch`: whoever he has written to lately and the ones he follows. */
export const talkNumbers = (ctx: Context): string[] => read(ctx).talks.filter(({ follow, lines }) => follow || lines.some(({ mine, at }) => mine && ctx.now.getTime() - Date.parse(at) < OPEN)).map(({ id }) => id);
/** He is writing with somebody right now: the computer comes back often. */
export const chatting = (ctx: Context): boolean => read(ctx).talks.some(({ lines }) => lines.some(({ mine, at }) => mine && ctx.now.getTime() - Date.parse(at) < 5 * MINUTE));

export const seen = async (ctx: Context, phone: string): Promise<void> => {
  if (read(ctx).talks.some(({ id, fresh }) => id === phone && fresh)) await edit(ctx, phone, (talk) => ({ ...talk, fresh: 0 }));
};
export const follow = (ctx: Context, phone: string, on: boolean, name?: string) => edit(ctx, phone, ({ follow: _, ...talk }) => ({ ...talk, ...(on ? { follow: true } : {}) }), on ? nameOf(ctx, phone, name) : undefined);
export const drop = (ctx: Context, phone: string) => edit(ctx, phone, () => null);

// ---------------------------------------------------------------- who waits for an answer

const source = (ctx: Context) => ctx.pc.state().filter(({ whatsapp }) => whatsapp).sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))[0];

/** The ones without an answer, less what he has already decided. The ones he never answers go at the end and say nothing. */
export function unanswered(ctx: Context): Unanswered[] {
  const { blind, rest = {} } = read(ctx);
  if (blind) return [];
  return (source(ctx)?.whatsapp?.waiting ?? [])
    .flatMap((item): Unanswered[] => {
      const said = rest[item.phone];
      const decided = said && said.last >= item.last;
      if (decided && (!said.until || Date.parse(said.until) > ctx.now.getTime())) return [];
      const quiet = item.seldom || said?.mute || (said?.no ?? 0) >= ENOUGH;
      return [{ ...item, name: nameOf(ctx, item.phone, item.name), ...(quiet ? { seldom: true } : {}), ...(decided && said.until ? { due: said.until } : {}) }];
    })
    .sort((a, b) => Number(a.seldom ?? false) - Number(b.seldom ?? false) || a.since.localeCompare(b.since));
}

async function decide(ctx: Context, phone: string, how: (before: Rest | undefined) => Omit<Rest, 'last'>): Promise<void> {
  const last = source(ctx)?.whatsapp?.waiting.find((item) => item.phone === phone)?.last;
  if (!last) return;
  await ctx.docs.update('whatsapp', NO_WHATSAPP, (doc) => {
    const before = doc.rest?.[phone];
    const all = Object.entries({ ...doc.rest, [phone]: { ...(before?.mute ? { mute: true } : {}), ...how(before), last } });
    return { ...doc, rest: Object.fromEntries(all.slice(-100)) };
  });
}

/** This evening, or tomorrow at ten when it is already late. */
function later({ now, timeZone }: Pick<Context, 'now' | 'timeZone'>): string {
  const today = dayOf(now, timeZone);
  return (wall(now, timeZone).hh < 18 ? instant(today, 20, 30, timeZone) : instant(addDays(today, 1), 10, 0, timeZone)).toISOString();
}
export const putOff = (ctx: Context, phone: string) => decide(ctx, phone, (before) => ({ no: before?.no, until: later(ctx) }));
export const noNeed = (ctx: Context, phone: string) => decide(ctx, phone, (before) => ({ no: (before?.no ?? 0) + 1 }));
/** Whether he wants to hear about this person. */
export async function mute(ctx: Context, phone: string, on: boolean): Promise<void> {
  await ctx.docs.update('whatsapp', NO_WHATSAPP, (doc) => ({ ...doc, rest: { ...doc.rest, [phone]: { last: doc.rest?.[phone]?.last ?? '', ...(on ? { mute: true } : {}) } } }));
}
export const look = (ctx: Context, on: boolean) => ctx.docs.update('whatsapp', NO_WHATSAPP, ({ blind: _, ...doc }) => ({ ...doc, ...(on ? {} : { blind: true }) }));
export const looks = (ctx: Context): boolean => !read(ctx).blind;

const mark = ({ since, due }: Unanswered) => `${since} ${due}`;
/** Beat of the clock: each one is told once, when it is already longer than he usually takes. */
export async function tickWaiting(ctx: Context): Promise<void> {
  if (asleep(ctx)) return;
  const late = unanswered(ctx).filter((item) => forgotten(item, ctx.now));
  let news: Unanswered[] = [];
  if (!late.some((item) => read(ctx).told?.[item.phone] !== mark(item))) return;
  await ctx.docs.update('whatsapp', NO_WHATSAPP, (doc) => {
    news = late.filter((item) => doc.told?.[item.phone] !== mark(item));
    return { ...doc, told: Object.fromEntries([...Object.entries(doc.told ?? {}).filter(([phone]) => !news.some((item) => item.phone === phone)), ...news.map((item) => [item.phone, mark(item)] as const)].slice(-100)) };
  });
  const [one, more] = news;
  if (!one) return;
  const tell = (item: Unanswered) => `${pile(item)}, ${sinceWhen(item.since, ctx.now)}`;
  await ctx.notify({
    id: `wa-waiting-${one.phone}-${mark(one)}`,
    title: more ? `Tienes a ${news.length} personas sin contestar` : `No has contestado a ${one.name}`,
    text: more ? news.slice(0, 6).map((item) => `${item.name}: ${tell(item)}.`).join('\n') : `Te ha mandado ${tell(one)}.`,
    sensitive: true,
    buttons: more
      ? answer('').map(({ url }) => ({ label: 'Verlos', url: url!.replace(/=$/, '') }))
      : [...answer(one.phone), { label: 'Luego', act: { action: 'talk', do: 'luego', phone: one.phone } }, { label: 'No hace falta', act: { action: 'talk', do: 'no', phone: one.phone } }],
  });
}
/** When the next one is due. */
export const nextWaiting = (ctx: Context): number => Math.min(...unanswered(ctx).filter(({ seldom }) => !seldom).map(({ due }) => Date.parse(due)).filter((at) => at > ctx.now.getTime()));

export function whatsappMorning(ctx: Context): string {
  const late = unanswered(ctx).filter((item) => forgotten(item, ctx.now));
  return late.length ? `En WhatsApp te falta contestar a ${listed([...late.slice(0, 3).map((item) => `${item.name} (${pile(item)})`), ...(late.length > 3 ? [`${late.length - 3} más`] : [])])}.` : '';
}

// ---------------------------------------------------------------- for the screen and the voice

export function readWhatsApp(ctx: Context) {
  const pcs = ctx.pc.state();
  return { linked: Boolean(source(ctx)) || pcs.some(({ tools }) => tools.includes('whatsapp')), online: pcs.some(({ online, tools }) => online && tools.includes('whatsapp')), look: looks(ctx), waiting: unanswered(ctx), talks: read(ctx).talks.map(publicTalk) };
}

/** Whoever he names: in the open conversations, among the ones that wait or, last, in his contacts. */
export function whoIs(ctx: Context, said: string): { phone: string; name: string } {
  const { talks, waiting } = readWhatsApp(ctx);
  const { people, whatsapp = [] } = ctx.docs.read('people', NO_PEOPLE);
  const known: Array<{ phone: string; name: string; role?: string }> = [
    ...talks.map(({ phone, name }) => ({ phone, name })),
    ...waiting.map(({ phone, name }) => ({ phone, name: name ?? tellPhone(phone) })),
    ...ctx.docs.read('contacts', NO_CONTACTS).contacts.flatMap(({ phone, name, role }) => (phone ? [{ phone, name, role }] : [])),
    ...[...people, ...whatsapp].flatMap(({ name, phones = [] }) => phones.slice(0, 1).map((phone) => ({ phone, name }))),
  ];
  const [best] = known.map((person) => ({ ...person, score: Math.max(likeness(person.name, said), person.role ? likeness(person.role, said) : 0) })).sort((a, b) => b.score - a.score);
  if (!best || best.score < 0.7) throw new ToolError(`No sé quién es ${said}. ¿Me das su número?`);
  return { phone: best.phone, name: best.name };
}
