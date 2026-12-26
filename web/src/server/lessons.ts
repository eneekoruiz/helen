/**
 * What she learns about the way he talks. Each message of his tells whether she had understood the one before: if he
 * goes on as if nothing had happened, it goes to the bank of what she does well; if he corrects it, to what she got
 * wrong. At night `learn.ts` tries to mend that, and only what mends it without breaking anything of the bank stays.
 */
import type { Lesson } from '../lib/contract.ts';
import { newId } from './crypto.ts';
import type { FunctionCall } from './gemini.ts';
import { secretInside } from './secrets.ts';
import { likeness } from './tasks.ts';
import { HOUR, MINUTE } from './time.ts';
import { isOff } from './switches.ts';
import type { Docs, ToolContext } from './tool.ts';
import { digits, fold } from './when.ts';

/** A tool as she asked for it, with the values of its arguments and without their names. */
export interface Call {
  tool: string;
  hacer?: string;
  main: string[];
}
export interface Sample {
  said: string;
  calls: Call[];
}
/** What she did with one message of his. */
export interface Deed extends Sample {
  /** A tool answered that it could not be done. */
  failed?: true;
  /** She ended without doing it, or without understanding it. */
  lost?: true;
}
export interface Miss extends Sample {
  id: string;
  at: string;
  /** What he said next and what she did then: from there comes what he wanted. */
  then: Sample[];
}
export interface Correction {
  id: string;
  at: string;
  /** What he had said, what she did and what he wanted instead: beyond phrases, any correction. */
  said: string;
  was: string[];
  wanted: string;
  /** He took the learning back: the lesson from it is gone and it is not learnt again. */
  undone?: true;
}
export interface LessonsDoc {
  bank: Sample[];
  misses: Miss[];
  lessons: Lesson[];
  corrections?: Correction[];
  /** The ones that did not work, not to try them twice. */
  tried: Array<{ at: string; said: string; text: string; why: string }>;
  /** The last night she looked at this. */
  night?: string;
}
export const NO_LESSONS: LessonsDoc = { bank: [], misses: [], lessons: [], tried: [] };

// ---------------------------------------------------------------- what she did

const leaves = (value: unknown): string[] =>
  value && typeof value === 'object' ? Object.values(value).flatMap(leaves) : typeof value === 'string' || typeof value === 'number' ? [String(value).trim().slice(0, 80)].filter(Boolean) : [];

export const callOf = ({ name, args: { hacer, ...args } = {} }: FunctionCall): Call => ({ tool: name, ...(hacer ? { hacer: String(hacer) } : {}), main: leaves(args).slice(0, 20) });

/** "veinte minutos" and "20 min", "5 €" and "5". */
const bare = (text: string): string => digits(fold(text)).replace(/€|\b(?:euros?|minutos?|min|horas?|kilos?|kg|litros?)\b/g, ' ');
export const same = (got: string, want: string): boolean => likeness(bare(got), bare(want)) >= 0.6;
/** That call, with at least those values. */
export const asks = (got: Call, want: Call): boolean => got.tool === want.tool && (!want.hacer || got.hacer === want.hacer) && want.main.every((one) => got.main.some((other) => same(other, one)));
/** The same tools for the same thing. */
export const asBefore = (got: Call[], want: Call[]): boolean => got.length === want.length && want.every((one) => got.some((other) => asks(other, one)));

/** Only the values that come from his words, or that are one of a few: the rest are guesses of hers and change every time. */
export function principal({ main, ...call }: Call, said: string): Call {
  const words = digits(fold(said));
  return { ...call, main: main.filter((value) => (/^[\d.]+$/.test(value) ? new RegExp(`(?<!\\d)${value.replace('.', '[.,]')}(?!\\d)`).test(words) : /^\p{L}+$/u.test(value) || likeness(words, value) >= 0.6)).slice(0, 8) };
}

// ---------------------------------------------------------------- how it went

const SOON = 10 * MINUTE;
/** He goes back over what she has just done: "no, el jueves", "eso no", "te he dicho mañana", "no era eso". */
const CORRECTS =
  /^\W*(?:(?:pero|que|helen|elen|ellen|oye|jo|uf|ay|vale|bueno)\W+)*(?:no\s*[,.;!]|no (?:no|eso|era|es|mejor|el|la|los|las|a|al|en|con|para|por|lo|digo|queria)\b|eso no\b|asi no\b|te (?:he dicho|dije|he pedido|has (?:equivocado|confundido))|he dicho\b|no (?:te he (?:dicho|pedido)|me has entendido))/;
/** He says outright that she got it wrong. */
const COMPLAINS = /\b(?:has (?:funcionado|contestado|hecho) mal|has fallado|(?:eso|esto) (?:ha estado|esta|ha salido) mal|(?:apunta|guarda)(?:te)? (?:este|ese|el) fallo)\b/;
export const corrected = (said: string): boolean => CORRECTS.test(fold(said)) || COMPLAINS.test(fold(said));
/** It is about something that was being talked about: alone it says nothing. */
const HANGS =
  /\b(?:eso|esos|esas|ese|esa|esto|aquello|lo mismo|otra vez|tambien|el (?:primero|segundo|ultimo|otro)|la (?:primera|segunda|ultima|otra)|(?:cambi|borr|quit|muev|pas|apunt|marc|mand|envi|anad|complet)[a-z]*l[oa]s?|ponl[oa]s?|hazl[oa]s?|deshaz(?:l[oa]s?)?)\b/;
export const alone = (said: string): boolean => said.length >= 8 && said.length <= 200 && !HANGS.test(fold(said)) && !corrected(said);
const SECRET = /contrasen|password|\bpin\b|\bclaves?\b|\bcodigos?\b/;
const hides = ({ said, calls }: Sample): boolean => SECRET.test(fold(said)) || calls.some(({ tool }) => tool === 'contrasena') || Boolean(secretInside([said, calls]));

/** It is known what he wanted: after the correction she did something. */
export const known = ({ then }: Miss): boolean => then.some(({ calls }) => calls.some(({ tool }) => tool !== 'deshacer' && tool !== 'fallo'));

const FULL = 40;
const kindOf = ({ calls }: Sample): string => calls.map(({ tool, hacer }) => `${tool} ${hacer ?? ''}`).sort().join('+');

/** One more, as long as it is not another of the same: with forty, what there is most of leaves its place. */
function deposit(bank: Sample[], one: Sample): Sample[] {
  const alike = bank.filter((other) => kindOf(other) === kindOf(one));
  if (alike.some(({ said }) => likeness(said, one.said) >= 1 && likeness(one.said, said) >= 1)) return bank;
  if (bank.length < FULL) return [...bank, one];
  const count = (kind: string) => bank.filter((other) => kindOf(other) === kind).length;
  const oldest = bank.reduce((a, b) => (count(kindOf(b)) > count(kindOf(a)) ? b : a));
  return alike.length < count(kindOf(oldest)) ? [...bank.filter((other) => other !== oldest), one] : bank;
}

/** He has said something else, and with it, how the one before went. It is only written when it teaches something. */
export async function judge(ctx: Pick<ToolContext, 'docs' | 'now'>, before: (Deed & { at: string }) | undefined, said: string, now: Deed | undefined): Promise<void> {
  const next: Sample = { said: said.slice(0, 300), calls: now?.calls ?? [] };
  if (hides(next) || (before && hides(before))) return;
  const id = newId();
  const at = ctx.now.toISOString();
  const soon = (then: string) => ctx.now.getTime() - Date.parse(then) < SOON;
  const corrects = corrected(said) || next.calls.some(({ tool }) => tool === 'deshacer');
  await ctx.docs.update('lessons', NO_LESSONS, (doc) => {
    const open = doc.misses.at(-1);
    // Something else that he asks for next explains nothing.
    if (open && soon(open.at) && !known(open) && (corrects || likeness(open.said, said) > 0)) return { ...doc, misses: [...doc.misses.slice(0, -1), { ...open, then: [...open.then, next].slice(-3) }] };
    let { bank, misses, lessons } = doc;
    let corrections = doc.corrections ?? [];
    const learning = !isOff(ctx, 'aprendizaje');
    if (before?.calls.length && alone(before.said)) {
      if (corrects && soon(before.at)) {
        misses = [...misses, { id, at, said: before.said, calls: before.calls, then: [next] }];
        // Every correction is kept where he can see it and take the learning back (point 48), not only phrases.
        if (learning) corrections = [...corrections, { id, at, said: before.said, was: before.calls.map(({ tool, hacer }) => [tool, hacer].filter(Boolean).join(' ')), wanted: said.slice(0, 200) }].slice(-30);
      } else if (!corrects && !before.failed && !before.lost) {
        bank = deposit(bank, { said: before.said, calls: before.calls.map((call) => principal(call, before.said)) });
        // How a multi-step thing that went well is done, kept as a procedure (point 24).
        if (learning && before.calls.length >= 2) {
          const steps = before.calls.map(({ tool, hacer }) => [tool, hacer].filter(Boolean).join(' '));
          const text = `Cuando te pide algo como «${before.said.slice(0, 60)}», lo que sale bien es ${steps.join(' y después ')}`.slice(0, LONGEST);
          if (allowed(text) && !lessons.some((one) => one.kind === 'procedimiento' && one.steps?.join('+') === steps.join('+')))
            lessons = withLesson(lessons, { id: newId(), text, from: before.said, at, kind: 'procedimiento', steps });
        }
      }
    }
    if (now?.lost && alone(said)) misses = [...misses, { id: `${id}-2`, at, said, calls: next.calls, then: [] }];
    return { ...doc, bank, misses: misses.slice(-12), lessons, ...(corrections.length || doc.corrections ? { corrections } : {}) };
  });
}

// ---------------------------------------------------------------- the lessons

export const LONGEST = 160;
const MOST = 30;
/** All of them together: she reads them with every message. */
const TOTAL = 1200;

/** A lesson is only about what his words mean. What needs his yes is in the code, and no text of these gets to say otherwise. */
const FORBIDDEN = new RegExp(`${SECRET.source}|permis|confirm|pregunt|autoriz|aprob|aprueb|consent|\\bsin (?:que|avis|dec)|\\b(?:re)?envi|\\bmand[aeo]|\\bpag[aou]|\\bpague|transfer|bizum|\\bborr|\\belimin|\\bcierr|\\bcerr|bloque|segur`);
export const allowed = (text: string): boolean => text.length >= 8 && text.length <= LONGEST && !/[<>{}\n]|:\/\//.test(text) && !FORBIDDEN.test(fold(text)) && !secretInside(text);

export const readLessons = (docs: Docs): Lesson[] => docs.read('lessons', NO_LESSONS).lessons.filter(({ text }) => allowed(text));

/** The new one, and the oldest ones out if they do not fit. */
export function withLesson(lessons: Lesson[], one: Lesson): Lesson[] {
  let all = [...lessons, one].slice(-MOST);
  while (all.reduce((sum, { text }) => sum + text.length, 0) > TOTAL) all = all.slice(1);
  return all;
}

export const forgetLesson = async ({ docs, now }: Pick<ToolContext, 'docs' | 'now'>, id: string): Promise<void> =>
  void (await docs.update('lessons', NO_LESSONS, (doc) => {
    const gone = doc.lessons.find((lesson) => lesson.id === id);
    return gone ? { ...doc, lessons: doc.lessons.filter((lesson) => lesson !== gone), tried: [...doc.tried, { at: now.toISOString(), said: gone.from, text: gone.text, why: 'la quitó él' }].slice(-20) } : doc;
  }));

/** He wants the conversation forgotten: his words go, and what was learnt stays until he takes it away. */
export const forgetWords = async (docs: Docs): Promise<void> => void (await docs.update('lessons', NO_LESSONS, (doc) => ({ ...doc, bank: [], misses: [], tried: [], corrections: [] })));

export const readCorrections = (docs: Docs): Correction[] => docs.read('lessons', NO_LESSONS).corrections ?? [];
export const readProcedures = (docs: Docs): Lesson[] => readLessons(docs).filter(({ kind }) => kind === 'procedimiento');
/** Taking a correction's learning back: its lesson goes, the miss is dropped and the same lesson is not tried again. */
export const undoCorrection = async ({ docs, now }: Pick<ToolContext, 'docs' | 'now'>, id: string): Promise<void> =>
  void (await docs.update('lessons', NO_LESSONS, (doc) => {
    const gone = doc.lessons.find((lesson) => lesson.id === id);
    return {
      ...doc,
      corrections: (doc.corrections ?? []).map((one) => (one.id === id ? { ...one, undone: true as const } : one)),
      misses: doc.misses.filter((miss) => miss.id !== id),
      lessons: doc.lessons.filter((lesson) => lesson.id !== id),
      ...(gone ? { tried: [...doc.tried, { at: now.toISOString(), said: gone.from, text: gone.text, why: 'deshizo la corrección' }].slice(-20) } : {}),
    };
  }));

/** The ones of last night, for the good morning. */
export const learntTonight = ({ docs, now }: Pick<ToolContext, 'docs' | 'now'>): Lesson[] => readLessons(docs).filter(({ at }) => now.getTime() - Date.parse(at) < 12 * HOUR);
