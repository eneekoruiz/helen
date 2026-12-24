import fs from "node:fs";
import path from "node:path";
import { writePrivate } from "./home.js";

/**
 * Who he can write to by WhatsApp and who waits for an answer of his. The messages are looked at here, on his
 * computer, and none is kept: what stays is who, how many, how long and since when. Groups are never looked at.
 */

export const file = (home: string, name: string): string =>
  path.join(home, `whatsapp-${name}.json`);
export function readJson<T>(target: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(target, "utf8")) as T;
  } catch {
    return fallback;
  }
}

export interface Incoming {
  key?: {
    id?: string;
    remoteJid?: string;
    remoteJidAlt?: string;
    senderPn?: string;
    fromMe?: boolean;
    participant?: string;
  };
  messageTimestamp?: unknown;
  message?: {
    conversation?: string;
    extendedTextMessage?: { text?: string };
    audioMessage?: { seconds?: unknown };
    imageMessage?: { caption?: string };
    videoMessage?: { caption?: string };
    documentMessage?: { caption?: string; fileName?: string };
    locationMessage?: unknown;
    contactMessage?: { displayName?: string };
    stickerMessage?: unknown;
    reactionMessage?: unknown;
  };
}

/** The number behind a chat of one person. */
export const phoneIn = (...ids: unknown[]): string | undefined =>
  ids
    .map((id) => /^(\d{7,15})(?::\d+)?@s\.whatsapp\.net$/.exec(String(id))?.[1])
    .filter(Boolean)
    .map((digits) => `+${digits}`)[0];

const clock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** What a message is, in words. Nothing for a reaction, a deletion and the like. */
export function what(
  message: Incoming["message"],
): { text: string; audio?: number; light?: boolean } | undefined {
  if (!message) return undefined;
  const words = (message.conversation ?? message.extendedTextMessage?.text)
    ?.toString()
    .trim();
  if (words) return { text: words, light: isLight(words) };
  if (message.audioMessage) {
    const audio = Math.max(
      0,
      Math.round(Number(message.audioMessage.seconds) || 0),
    );
    return { text: `(Audio de ${clock(audio)})`, audio };
  }
  const [kind, note] = message.imageMessage
    ? ["Foto", message.imageMessage.caption]
    : message.videoMessage
      ? ["Vídeo", message.videoMessage.caption]
      : message.documentMessage
        ? [
            "Documento",
            message.documentMessage.caption ?? message.documentMessage.fileName,
          ]
        : message.locationMessage
          ? ["Ubicación"]
          : message.contactMessage
            ? ["Contacto", message.contactMessage.displayName]
            : [];
  if (kind) return { text: `(${kind})${note ? ` ${note.trim()}` : ""}` };
  return message.stickerMessage
    ? { text: "(Sticker)", light: true }
    : undefined;
}

// Spanish and Basque: what closes a conversation and nobody expects an answer to.
const LIGHT = new Set(
  (
    "ok oki okey okay vale va venga dale perfecto genial guay top bien muy gracias muchas mil nada de adios chao ciao bye " +
    "hasta luego manana pronto ahora despues hago hacemos lo la los las te me se nos os digo dices veo vemos miro hablamos aviso " +
    "ya hare dire mirare buenas buenos noches dias tardes que descanses descansa duermas igualmente si no claro entendido acuerdo hecho " +
    "listo recibido un una beso besos besitos abrazo muak a y tu tambien mi voy vamos dormir cama por supuesto tranqui tranquilo tranquila " +
    "bai ez ados aupa agur gero arte eskerrik asko mila esker ondo bihar segi musu musuak gabon egun on"
  ).split(" "),
);
/** "Vale, luego lo hago", "jajaja ok", an adiós or an emoji. */
export function isLight(text: string): boolean {
  if (/[?¿]/.test(text)) return false;
  const words = text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .filter((word) => !/^(?:j[aeiou]*)+h?$|^x+d+$/.test(word))
    // "valeee" and "okkk" are the same thing said with more feeling.
    .map((word) => (LIGHT.has(word) ? word : word.replace(/(.)\1+/g, "$1")));
  return words.length <= 9 && words.every((word) => LIGHT.has(word));
}
/** It is waiting for something of his. */
const asks = (text: string): boolean =>
  /[?¿]|\b(?:d[ií]me|dec[ií]dme|av[ií]same|cu[ée]ntame|cont[ée]stame|resp[óo]ndeme|m[áa]ndame|p[áa]same|env[ií]ame|ll[áa]mame|necesito|puedes|podr[ií]as|me dices|cuando puedas|esan|deitu|bidali)\b/iu.test(
    text,
  );

// -------------------------------------------------------------------------------------- who he talks to

const PEOPLE = 1500;
const RECENT = 30;

export interface Directory {
  /** `saved`: with the name he gave them; the rest, as they call themselves. */
  people: Array<{ phone: string; name: string; saved?: true }>;
  recent: Array<{ phone: string; at: string }>;
  /** The names he has saved have been asked for once. */
  whole?: true;
}
interface Card {
  id?: unknown;
  /** With the new hidden ids, the number comes apart. */
  phoneNumber?: unknown;
  /** As he saved it. The other two are what they call themselves. */
  name?: unknown;
  verifiedName?: unknown;
  notify?: unknown;
}
interface Talk {
  id?: unknown;
  pnJid?: unknown;
  conversationTimestamp?: unknown;
}

const nameIn = (...said: unknown[]): string | undefined =>
  said
    .map((name) =>
      typeof name === "string"
        ? name
            .replace(/[\p{Cc}\p{Cf}]/gu, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 80)
        : "",
    )
    .find((name) => /\p{L}/u.test(name));
const instant = (seconds: unknown): string | undefined => {
  const value = Number(String(seconds ?? ""));
  return value > 0 ? new Date(value * 1000).toISOString() : undefined;
};

export const directory = (home: string): Directory =>
  readJson<Directory>(file(home, "people"), { people: [], recent: [] });

export function keepPeople(
  home: string,
  {
    contacts = [],
    chats = [],
    whole,
  }: { contacts?: Card[]; chats?: Talk[]; whole?: true },
): void {
  const before = directory(home);
  const people = new Map(before.people.map((one) => [one.phone, one]));
  for (const { id, phoneNumber, name, verifiedName, notify } of contacts) {
    const phone = phoneIn(phoneNumber, id);
    const saved = nameIn(name);
    const called = saved ?? nameIn(verifiedName, notify);
    // The name he gave them stays over the one they give themselves.
    if (phone && called && (saved || !people.get(phone)?.saved))
      people.set(phone, {
        phone,
        name: called,
        ...(saved ? { saved: true } : {}),
      });
  }
  const recent = new Map(before.recent.map((one) => [one.phone, one.at]));
  for (const { id, pnJid, conversationTimestamp } of chats) {
    const phone = phoneIn(pnJid, id);
    const at = instant(conversationTimestamp);
    if (phone && at && at > (recent.get(phone) ?? "")) recent.set(phone, at);
  }
  const next: Directory = {
    people: [...people.values()]
      // His own contacts go first when there is no room for everybody.
      .sort(
        (a, b) =>
          Number(b.saved ?? 0) - Number(a.saved ?? 0) ||
          a.name.localeCompare(b.name, "es"),
      )
      .slice(0, PEOPLE),
    recent: [...recent]
      .map(([phone, at]) => ({ phone, at }))
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, RECENT),
    ...(whole || before.whole ? { whole: true } : {}),
  };
  if (JSON.stringify(next) !== JSON.stringify(before))
    writePrivate(file(home, "people"), JSON.stringify(next));
}

// --------------------------------------------------------------------------------- who waits for an answer

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** After this it is not something he has forgotten: he has let it go. */
const GONE = 14 * DAY;

export interface Unanswered {
  since: string;
  last: string;
  texts: number;
  audios: number;
  /** Of all the voice messages together. */
  seconds: number;
  asks?: true;
}
interface Waiting {
  /** He wants it looked at. Until the web says so, nothing is. */
  on?: boolean;
  chats: Record<string, Unanswered>;
  /** What he usually takes with each one, in minutes, and how many times he has let it go. */
  habits: Record<string, { waits: number[]; left: number }>;
}
const waitingIn = (home: string): Waiting =>
  readJson<Waiting>(file(home, "waiting"), { chats: {}, habits: {} });

/** Off, it forgets who was waiting. What he usually takes stays. */
export function lookAtWaiting(home: string, on: boolean): void {
  const now = waitingIn(home);
  if (Boolean(now.on) !== on)
    writePrivate(
      file(home, "waiting"),
      JSON.stringify({ ...now, on, ...(on ? {} : { chats: {} }) }),
    );
}

/** Counts what they send until he answers. The words are looked at and dropped. */
export function keepWaiting(
  home: string,
  messages: Incoming[],
  owner: string | undefined,
  now: Date = new Date(),
): void {
  const all = waitingIn(home);
  if (!all.on) return;
  const before = JSON.stringify(all);
  const letGo = (phone: string, at: number): void => {
    const open = all.chats[phone];
    if (!open || at - Date.parse(open.last) <= GONE) return;
    const { waits = [], left = 0 } = all.habits[phone] ?? {};
    all.habits[phone] = { waits, left: left + 1 };
    delete all.chats[phone];
  };
  const inOrder = messages
    .flatMap((msg) => {
      const at = instant(msg.messageTimestamp);
      const phone = phoneIn(
        msg.key?.remoteJid,
        msg.key?.remoteJidAlt,
        msg.key?.senderPn,
      );
      return at && phone && phone !== owner && !msg.key?.participant
        ? [{ msg, at, phone }]
        : [];
    })
    .sort((a, b) => a.at.localeCompare(b.at));
  for (const { msg, at, phone } of inOrder) {
    letGo(phone, Date.parse(at));
    const open = all.chats[phone];
    if (msg.key!.fromMe) {
      const habit = (all.habits[phone] ??= { waits: [], left: 0 });
      if (!open || at < open.since) continue;
      const minutes = Math.round(
        (Date.parse(at) - Date.parse(open.since)) / 60_000,
      );
      all.habits[phone] = {
        waits: [...habit.waits, minutes].slice(-12),
        left: 0,
      };
      delete all.chats[phone];
      continue;
    }
    const said = what(msg.message);
    if (!said || said.light || now.getTime() - Date.parse(at) > GONE) continue;
    if (open && at <= open.last) continue;
    all.chats[phone] = {
      since: open?.since ?? at,
      last: at,
      texts: (open?.texts ?? 0) + (said.audio === undefined ? 1 : 0),
      audios: (open?.audios ?? 0) + (said.audio === undefined ? 0 : 1),
      seconds: (open?.seconds ?? 0) + (said.audio ?? 0),
      ...(open?.asks || asks(said.text) ? { asks: true } : {}),
    };
  }
  for (const phone of Object.keys(all.chats)) letGo(phone, now.getTime());
  if (JSON.stringify(all) !== before)
    writePrivate(file(home, "waiting"), JSON.stringify(all));
}

/** When it stops being his usual time and starts to be something he has forgotten. */
function dueAt(
  since: string,
  habit: { waits: number[]; left: number } | undefined,
): string {
  const waits = [...(habit?.waits ?? [])].sort((a, b) => a - b);
  const usual = waits[Math.floor(waits.length / 2)]! * 60_000;
  const patience =
    waits.length >= 3 ? Math.min(3 * DAY, Math.max(3 * HOUR, usual * 3)) : DAY;
  return new Date(Date.parse(since) + patience).toISOString();
}

export interface WhatsAppOverview {
  recent: Array<{ phone: string; name?: string }>;
  waiting: Array<
    Unanswered & { phone: string; name?: string; due: string; seldom?: true }
  >;
}

/** What the web is told in every report. Only people he knows: saved by him, or that he has written to. */
export function overview(
  home: string,
  now: Date = new Date(),
): WhatsAppOverview {
  const { people, recent } = directory(home);
  const by = new Map(people.map((one) => [one.phone, one]));
  const { on, chats, habits } = waitingIn(home);
  const called = (phone: string) => {
    const name = by.get(phone)?.name;
    return { phone, ...(name ? { name } : {}) };
  };
  return {
    recent: recent.slice(0, 12).map(({ phone }) => called(phone)),
    waiting: on
      ? Object.entries(chats)
          .filter(
            ([phone, { last }]) =>
              (by.get(phone)?.saved || habits[phone]) &&
              now.getTime() - Date.parse(last) < GONE,
          )
          .map(([phone, chat]) => ({
            ...called(phone),
            ...chat,
            due: dueAt(chat.since, habits[phone]),
            // The ones he never answers are told apart: nobody has to remind him of them.
            ...((habits[phone]?.left ?? 0) >= 2
              ? { seldom: true as const }
              : {}),
          }))
          .sort((a, b) => b.last.localeCompare(a.last))
          .slice(0, 20)
      : [],
  };
}
