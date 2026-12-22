/**
 * What the Recordatorios app understands by looking at its lists and tasks: what a list is for, how often something
 * repeats and whether it is already done. Ported from its shared/periodicity.js, specialLists.ts and TaskService.ts:
 * Helen has to agree with what he sees there.
 */
import type { Repeats } from '../lib/contract.ts';
import type { Raw, Snapshot } from './recordatorios.ts';
import { DAY, dayOf, mondayOf } from './time.ts';
import { fold } from './when.ts';

/** `log`, `library`, `gym` and `goals` are not things to do today. `guide` is the tour of the app. */
export type ListKind = 'plain' | 'shopping' | 'events' | 'gym' | 'library' | 'log' | 'goals' | 'expiry' | 'guide';

export const INBOX = { id: 'inbox', name: 'Bandeja de entrada' };
export const HIDDEN = 'user_preferences_';

const KINDS: Array<[ListKind, RegExp, RegExp]> = [
  ['guide', /^primeros_pasos$/, /^$/],
  ['expiry', /^caducidades$/, /caducidad|suscripcion|vencimiento/],
  ['log', /^que_?he_?hecho$/, /que he hecho|quehehecho|bitacora|vivencias|diario/],
  ['shopping', /^(?:compras?|supermercado)$/, /supermercado|^(?!.*(?:limpieza|quehacer)).*compra/],
  ['gym', /^(?:gimnasio|gym|gym-routine|entrenamiento)$/, /gimnasio|gym|entrenamiento/],
  [
    'library',
    /^(?:series|peliculas|libros|biblioteca\w*|lecturas|anime|manga|podcasts|musica|canciones|recuerda)$/,
    /serie|pelicula|film|cinema|libro|lectura|biblioteca|podcast|musica|cancion|recuerda|apellidos|watchlist|anime/,
  ],
  ['goals', /proposito|prop_sito|meta|objetivo|resolucion/, /proposito|meta|objetivo|resolucion|sueno|deseo/],
  ['events', /^(?:eventos|citas|cumpleanos)$/, /evento|cita|cumplean|aniversario|calendario|concierto|fecha/],
];
const TYPES: Record<string, ListKind> = { events: 'events', goals: 'goals', library: 'library', caducidades: 'expiry', que_he_hecho: 'log' };

export function listKind(id: string, list?: Raw): ListKind {
  const byId = KINDS.find(([, ids]) => ids.test(fold(id)))?.[0];
  if (byId) return byId;
  const type = list?.specialType ?? list?.listType;
  if (TYPES[type]) return TYPES[type];
  const byName = list?.name ? KINDS.find(([, , names]) => names.test(fold(list.name)))?.[0] : undefined;
  // He chose another type for it: its name alone does not make it one of these.
  return byName && !(type && ['events', 'goals', 'log'].includes(byName)) ? byName : 'plain';
}

const PREFIX = /^\s*[[(](d|diari[oa]|s|semanal|m|mensual|a|anual)[\])]\s*[:-]?\s*/i;
export const cleanTitle = (title: unknown): string => String(title ?? '').replace(PREFIX, '').trim();

const LETTER: Record<string, Repeats> = { d: 'day', s: 'week', m: 'month', a: 'year' };
const inCode = (text: string): Repeats | null =>
  /day|diari/.test(text) ? 'day' : /week|seman/.test(text) ? 'week' : /month|mensu/.test(text) ? 'month' : /year|anual/.test(text) ? 'year' : null;

function inName(text: string): Repeats | null {
  if (text.includes('aburr')) return null;
  if (/\bd[ií]a\s*\d+\b/.test(text)) return 'week';
  if (/diari|recurrent|vital|h[áa]bito|\bd[ií]as?\b/.test(text)) return 'day';
  if (/seman|\bsem\b/.test(text)) return 'week';
  if (/mensu|\bmes(?:es)?\b/.test(text)) return 'month';
  return /anual|(?<![\p{L}])a[ñn]os?(?![\p{L}])/u.test(text) ? 'year' : null;
}

export const listOf = (task: Raw): string => String(task.categoryId || task.category_id || INBOX.id);

export function repeatsOf(task: Raw, data: Pick<Snapshot, 'lists' | 'sections'>): Repeats | null {
  const sectionId = String(task.sectionId ?? task.section_id ?? '');
  const section = sectionId.toLowerCase();
  const title = String(task.title ?? '').toLowerCase();
  if (section.includes('aburr') || title.includes('te aburres') || title.includes('que quiero aprender')) return null;
  const prefix = PREFIX.exec(title);
  if (prefix) return LETTER[prefix[1]![0]!]!;
  const coded = inCode(String(task.cycle_id ?? '').toLowerCase()) ?? inCode(String(task.frequencyLevel ?? task.frequency ?? '').toLowerCase());
  if (coded) return coded;

  const id = listOf(task).toLowerCase();
  const list = data.lists.get(listOf(task));
  const name = String(list?.name ?? '').toLowerCase();
  if (list?.listType === 'goals' || /proposito|prop_sito/.test(id) || fold(name).includes('proposito')) return null;

  if (section) {
    const byId = /diari|vital|habito/.test(section) ? 'day' : inCode(section);
    if (byId) return byId;
    const seen = new Set<string>();
    for (let at = data.sections.get(sectionId); at && !seen.has(at.id); at = at.parentId ? data.sections.get(at.parentId) : undefined) {
      seen.add(at.id);
      const found = inName(`${at.name ?? ''} ${at.id}`.toLowerCase());
      if (found) return found;
    }
  }
  if (id === 'gimnasio' || id === 'gym' || /gimnasio|gym|entreno/.test(name)) return /diari|core|estiramiento/.test(`${section} ${title}`) ? 'day' : 'week';
  return inCode(id) ?? inName(name) ?? (Number(task.targetCount) > 1 ? 'day' : null);
}

/** Days of a rhythm of his own ("cada 10 días"), which only the app can create. */
export const customCycle = (task: Raw, data: Pick<Snapshot, 'cycles'>): number | null => {
  const days = task.cycle_id && !inCode(String(task.cycle_id).toLowerCase()) ? Number(data.cycles.get(task.cycle_id)?.daysValue) : 0;
  return days > 0 ? days : null;
};

/** The day, week, month or year a day belongs to: two days are in the same one when these are equal. */
export const periodOf = (day: string, every: Repeats): string =>
  every === 'day' ? day : every === 'week' ? mondayOf(day) : every === 'month' ? day.slice(0, 7) : day.slice(0, 4);

export const stamps = (history: unknown): number[] =>
  (Array.isArray(history) ? history : []).map((stamp) => new Date(stamp).getTime()).filter(Number.isFinite);

/** Done, or skipped, for the current day, week, month or year when it repeats. */
export function isDone(task: Raw, every: Repeats | null, cycle: number | null, now: Date, timeZone: string): boolean {
  if (every || cycle) {
    const history = [...stamps(task.completionHistory), ...stamps(task.skipHistory)];
    const current = every && periodOf(dayOf(now, timeZone), every);
    return history.some((at) => (every ? periodOf(dayOf(at, timeZone), every) === current : now.getTime() - at < cycle! * DAY));
  }
  if (Number(task.targetCount) > 1) return Number(task.currentCount ?? 0) >= Number(task.targetCount);
  return task.status === 'completed' || Boolean(task.completed_at) || Boolean(task.completed);
}
