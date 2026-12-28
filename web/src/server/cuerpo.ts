/**
 * What la nutricionista and el coach keep: watched allergens, their proposals (nothing applied without his yes),
 * recipes saved from links, progress photos, usual dishes, water, the guided workout, his measures
 * and preferences, and which weekly menu is already in his calendar. One hidden document, like the rest.
 */
import type { BodyPrefs, BodyProposal, CuerpoView, GuidedSession, ProgressPhoto, RecipeSummary, UsualDish, WatchedAllergen } from '../lib/contract.ts';
import { plain, startingPoint } from '../lib/cuerpo.ts';
import { listed } from '../lib/money.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { lifts } from './gym.ts';
import { after, type JournalEntry } from './recordatorios.ts';
import { addDays, dayOf, instant, startOfDay } from './time.ts';
import { readSpots } from './spots.ts';
import { ToolError, type Docs, type ToolContext } from './tool.ts';

export interface CuerpoDoc {
  allergens?: WatchedAllergen[];
  proposals?: BodyProposal[];
  recipes?: RecipeSummary[];
  photos?: ProgressPhoto[];
  usual?: UsualDish[];
  water?: Array<{ day: string; ml: number }>;
  guided?: GuidedSession;
  prefs?: BodyPrefs;
  menuSync?: CuerpoView['menuSync'];
}
export const NO_CUERPO: CuerpoDoc = {};
export const readCuerpo = (docs: Docs): CuerpoDoc => docs.read('cuerpo', NO_CUERPO);
export const editCuerpo = (ctx: Pick<ToolContext, 'docs'>, change: (doc: CuerpoDoc) => CuerpoDoc) => ctx.docs.update('cuerpo', NO_CUERPO, change);

/** As the screens see it, with the health his phone or watch has counted (38). */
export function cuerpoView(ctx: Context): CuerpoView {
  const doc = readCuerpo(ctx.docs);
  return {
    allergens: doc.allergens ?? [],
    proposals: (doc.proposals ?? []).slice(-20),
    recipes: doc.recipes ?? [],
    photos: (doc.photos ?? []).slice(-60),
    usual: doc.usual ?? [],
    water: (doc.water ?? []).slice(-31),
    ...(doc.guided ? { guided: doc.guided } : {}),
    lifts: lifts(ctx),
    health: readSpots(ctx).health.map(({ day, steps, minutes, sleepMinutes, heartRate, restingHeartRate, weightKg, source }) => ({
      day,
      ...(steps === undefined ? {} : { steps }),
      ...(minutes === undefined ? {} : { minutes }),
      ...(sleepMinutes === undefined ? {} : { sleepMinutes }),
      ...(heartRate === undefined ? {} : { heartRate }),
      ...(restingHeartRate === undefined ? {} : { restingHeartRate }),
      ...(weightKg === undefined ? {} : { weightKg }),
      ...(source ? { source } : {}),
    })),
    prefs: doc.prefs ?? {},
    ...(doc.menuSync ? { menuSync: doc.menuSync } : {}),
  };
}

export async function addProposal(ctx: ToolContext, proposal: Omit<BodyProposal, 'id' | 'at' | 'status'>): Promise<BodyProposal> {
  const kept: BodyProposal = { ...proposal, id: newId(), at: ctx.now.toISOString(), status: 'pendiente' };
  await editCuerpo(ctx, (doc) => {
    // The same proposal twice is one: she does not nag with duplicates.
    const same = (doc.proposals ?? []).some((one) => one.status === 'pendiente' && one.kind === kept.kind && one.text === kept.text);
    return same ? doc : { ...doc, proposals: [...(doc.proposals ?? []), kept].slice(-40) };
  });
  return kept;
}

export async function decideProposal(ctx: ToolContext, id: string, accept: boolean): Promise<BodyProposal> {
  let found: BodyProposal | undefined;
  await editCuerpo(ctx, (doc) => ({
    ...doc,
    proposals: (doc.proposals ?? []).map((one) => {
      if (one.id !== id) return one;
      found = { ...one, status: accept ? 'aceptada' : 'descartada' };
      return found;
    }),
  }));
  if (!found) throw new ToolError('Esa propuesta ya no está.');
  return found;
}

/** His weights, the oldest first: the ones he has noted and the ones his phone has sent. */
export async function weightsOf(ctx: Context): Promise<Array<{ day: string; kg: number }>> {
  const journal = await ctx.store.journal.search({ kind: 'body', limit: 200 }).catch(() => []);
  return [
    ...journal.filter(({ data }) => data.date && data.weight > 0).map(({ data }) => ({ day: data.date as string, kg: data.weight as number })),
    ...readSpots(ctx).health.flatMap(({ day, weightKg }) => (weightKg ? [{ day, kg: weightKg }] : [])),
  ].sort((a, b) => a.day.localeCompare(b.day));
}

/** Where to start when nobody has given him a figure: what is missing, why not or the proposal, that waits for his yes. */
export async function proposeStart(ctx: Context, who: string, weight?: number): Promise<string> {
  const { heightCm, born, sex, activity, goal } = readCuerpo(ctx.docs).prefs ?? {};
  const weightKg = weight ?? (await weightsOf(ctx)).at(-1)?.kg;
  if (!heightCm || !born || !sex || !activity || !weightKg) {
    const missing = [!heightCm && 'cuánto mides', !born && 'en qué año naciste', !sex && 'si eres hombre o mujer', !weightKg && 'cuánto pesas', !activity && 'cuánto te mueves (poco, algo, bastante o mucho)'].filter((one): one is string => Boolean(one));
    return `Nadie te ha puesto kcal todavía. Para calcularte por dónde empezar, dime ${listed(missing)}.`;
  }
  const start = startingPoint({ sex, age: Number(dayOf(ctx.now, ctx.timeZone).slice(0, 4)) - born, heightCm, weightKg, activity, goal });
  if (typeof start === 'string') return start;
  await addProposal(ctx, { kind: 'kcal', who, text: `Empezar con ${start.kcal} kcal y ${start.protein} g de proteína al día.`, detail: start.why, kcal: start.kcal, protein: start.protein });
  return `${start.why} Te lo dejo como propuesta: dime que sí y lo pongo.`;
}

export async function watchAllergen(ctx: ToolContext, name: string, by?: string): Promise<WatchedAllergen[]> {
  const clean = name.trim().slice(0, 60);
  if (!clean) throw new ToolError('Falta qué alérgeno vigilar.');
  const doc = await editCuerpo(ctx, (old) => {
    const allergens = old.allergens ?? [];
    if (allergens.some((one) => one.name.toLowerCase() === clean.toLowerCase())) return old;
    if (allergens.length >= 30) throw new ToolError('Ya hay 30 alérgenos vigilados.');
    return { ...old, allergens: [...allergens, { id: newId(), name: clean, ...(by ? { by: by.slice(0, 60) } : {}), at: ctx.now.toISOString() }] };
  });
  return doc.allergens ?? [];
}

export const unwatchAllergen = async (ctx: ToolContext, id: string): Promise<void> =>
  void (await editCuerpo(ctx, (doc) => ({ ...doc, allergens: (doc.allergens ?? []).filter((one) => one.id !== id) })));

export async function saveRecipe(ctx: ToolContext, recipe: RecipeSummary): Promise<RecipeSummary> {
  const kept = { ...recipe, savedAt: ctx.now.toISOString() };
  await editCuerpo(ctx, (doc) => {
    // The same one again takes the place of the one there was: by its link or, dictated, by its name.
    const recipes = (doc.recipes ?? []).filter((one) => one.sourceUrl !== kept.sourceUrl || (!kept.sourceUrl && plain(one.name) !== plain(kept.name)));
    if (recipes.length >= 200) throw new ToolError('Ya hay 200 recetas guardadas.');
    return { ...doc, recipes: [...recipes, kept] };
  });
  return kept;
}

export const deleteRecipe = async (ctx: ToolContext, id: string): Promise<void> =>
  void (await editCuerpo(ctx, (doc) => ({ ...doc, recipes: (doc.recipes ?? []).filter((one) => one.id !== id) })));

export async function savePhoto(ctx: ToolContext, photo: Omit<ProgressPhoto, 'id'>): Promise<ProgressPhoto> {
  const kept: ProgressPhoto = { ...photo, id: newId() };
  await editCuerpo(ctx, (doc) => ({ ...doc, photos: [...(doc.photos ?? []), kept].slice(-200) }));
  return kept;
}

/** Absolute for the day, so sending it again from the offline queue counts once (70). */
export const setWater = async (ctx: ToolContext, day: string, ml: number): Promise<void> =>
  void (await editCuerpo(ctx, (doc) => ({ ...doc, water: [...(doc.water ?? []).filter((one) => one.day !== day), { day, ml: Math.max(0, Math.min(10_000, Math.round(ml))) }].sort((a, b) => a.day.localeCompare(b.day)).slice(-90) })));

export const saveGuided = async (ctx: ToolContext, session: GuidedSession): Promise<void> =>
  void (await editCuerpo(ctx, (doc) => (doc.guided && doc.guided.updatedAt > session.updatedAt ? doc : { ...doc, guided: session })));

export const setPrefs = async (ctx: ToolContext, prefs: BodyPrefs): Promise<void> =>
  void (await editCuerpo(ctx, (doc) => ({ ...doc, prefs: { ...doc.prefs, ...prefs } })));

/** Body weight from his watch or phone goes where his own figures go: the journal his app shows (35, 38). */
export async function writeWeight(ctx: Context, day: string, weightKg: number): Promise<boolean> {
  const old = (await ctx.store.journal.search({ kind: 'body', from: startOfDay(addDays(day, -1), ctx.timeZone), to: startOfDay(addDays(day, 2), ctx.timeZone) })).filter(({ data }) => data.date === day);
  const body = old[0];
  const id = body?.id ?? `body-${day}`;
  const updatedAt = after(body?.updatedAt);
  const data: JournalEntry['data'] = { ...body?.data, weight: Math.round(weightKg * 100) / 100, id, date: day, createdAt: updatedAt };
  const entry: JournalEntry = { id, kind: 'body', at: body?.at ?? instant(day, 12, 0, ctx.timeZone).toISOString(), text: `Peso ${String(data.weight).replace('.', ',')} kg`, data, updatedAt };
  return ctx.docs.keep([entry], old);
}
