/**
 * A life to try Helen without an account: invented data that travels in the browser, sealed, and changes for real.
 * Nothing leaves the server and no computer or person is ever contacted.
 */
import type { AgentQuota, Diet, DietMeal, Life, LogBook, LogEntry, MatterKind, Meal, Money, Moment, Movement, PcReport, RepoState, Watch } from '../lib/contract.ts';
import { eatenAt, lookOne, timeOf } from '../lib/diet.ts';
import { newId, seal, unseal } from './crypto.ts';
import { NO_HOUSE, type HouseDoc } from './extras/details.ts';
import { NO_FAILURES, type FailuresDoc } from './failures.ts';
import { docId, type ChatDoc, type MealsDoc, type MemoryDoc, type PcDoc } from './docs.ts';
import type { InboxDoc } from './inbox.ts';
import type { CleanupDoc } from './cleanup.ts';
import type { SignupsDoc } from './signups.ts';
import { NO_LESSONS, type LessonsDoc } from './lessons.ts';
import { NO_SPOTS, type SpotsDoc } from './spots.ts';
import type { TripsDoc } from './trips.ts';
import { NO_UNI, type UniDoc } from './uni.ts';
import type { WhatsAppDoc } from './whatsapp.ts';
import { NO_MONEY } from './money.ts';
import { emptySnapshot, type AppNotice, type AppTool, type Change, type Journal, type JournalEntry, type Raw, type Snapshot, type Store } from './recordatorios.ts';
import { addDays, addMonths, DAY, dayOf, HOUR, instant, MINUTE } from './time.ts';
import { ToolError } from './tool.ts';
import { fold } from './when.ts';

const WEEK_SECONDS = 7 * 86_400;

interface DemoState {
  tasks: Raw[];
  lists: Raw[];
  sections: Raw[];
  preferences: Record<string, any>;
  journal: JournalEntry[];
}

/** What the app finds in his journal, for when there is no app. */
export const searchEntries = (entries: JournalEntry[], { kind, q = '', from, to, limit = 100 }: Parameters<Journal['search']>[0]): JournalEntry[] => {
  const words = fold(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return entries
    .filter((entry) => !entry.deleted && (!kind || kind.split(',').includes(entry.kind)) && (!from || new Date(entry.at) >= from) && (!to || new Date(entry.at) < to) && words.every((word) => fold(entry.text).includes(word)))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
};

/** What the app takes of what it is sent: the latest change wins. */
export const newer = (kept: JournalEntry[], sent: JournalEntry[]): JournalEntry[] => sent.filter(({ id, updatedAt }) => !kept.some((old) => old.id === id && old.updatedAt > updatedAt));

/** What `log_workout` does in the app, also for when there is none: each set goes into its exercise, and what is in no routine, into «Qué he hecho». */
export function logWorkout(tasks: Map<string, Raw>, { date, entries }: { date: string; entries: Array<{ exercise: string; taskId?: string; sets: Array<{ weightKg?: number; reps?: number }>; notes?: string }> }) {
  const at = Date.parse(date);
  const updated_at = new Date().toISOString();
  const logged = entries.map(({ exercise, taskId = '', sets, notes = '' }) => {
    const weightLogs = sets.flatMap(({ weightKg, reps }, i) => (weightKg === undefined && !reps ? [] : [{ set: i + 1, weightKg: weightKg ?? 0, ...(reps ? { reps } : {}), date }]));
    const old = tasks.get(taskId);
    if (!old) {
      const id = newId();
      tasks.set(id, { id, type: 'task', title: `Gimnasio · ${exercise.charAt(0).toUpperCase()}${exercise.slice(1)}`, categoryId: 'que_he_hecho', status: 'completed', completed_at: date, completionHistory: [at], weightLogs, description: [`${sets.length} ${sets.length === 1 ? 'serie' : 'series'}`, notes].filter(Boolean).join(' · '), version: 1, created_at: date, updated_at });
      return { exercise, sets: sets.length, created: true };
    }
    const target = Math.max(1, Number(old.targetCount) || 1);
    const currentCount = Math.min(target, sets.length);
    const history = [...(old.completionHistory ?? []), ...(currentCount >= target ? [at] : [])];
    tasks.set(taskId, { ...old, currentCount, completionHistory: history, weightLogs: [...(old.weightLogs ?? []), ...weightLogs], ...(notes ? { description: [old.description, notes].filter(Boolean).join('\n') } : {}), version: Number(old.version ?? 1) + 1, updated_at });
    return { exercise, matched: old.title, taskId, sets: sets.length, created: false };
  });
  return { success: true, logged };
}

export class DemoStore implements Store {
  readonly accountId = 'demo';
  readonly demo = true;
  readonly data: Snapshot;
  private entries: JournalEntry[];

  /** From what the browser sends back; anything else starts again. */
  constructor(sealed: unknown, now: Date, timeZone: string) {
    const { tasks, lists, sections = [], preferences, journal = [] } = unseal<DemoState>('demo', typeof sealed === 'string' ? sealed : undefined) ?? invent(now, timeZone);
    this.entries = journal;
    this.data = { ...emptySnapshot(), preferences, tasks: new Map(tasks.map((task) => [task.id, task])), lists: new Map(lists.map((list) => [list.id, list])), sections: new Map(sections.map((section) => [section.id, section])) };
    // The computer at home is always on in the demo.
    const pc = this.data.lists.get(docId('pc'))?.helen as PcDoc | undefined;
    if (pc?.devices['demo-casa']) pc.devices['demo-casa'].at = now.toISOString();
  }

  seal(): string {
    return seal('demo', { tasks: [...this.data.tasks.values()], lists: [...this.data.lists.values()], sections: [...this.data.sections.values()], preferences: this.data.preferences, journal: this.entries } satisfies DemoState, WEEK_SECONDS);
  }

  async load(): Promise<Snapshot> {
    return this.data;
  }

  async write(build: (data: Snapshot, lost: ReadonlySet<string>) => Change): Promise<void> {
    const change = build(this.data, new Set());
    for (const kind of ['tasks', 'lists'] as const)
      for (const item of change[kind] ?? []) this.data[kind].set(item.id, { ...item, version: (this.data[kind].get(item.id)?.version ?? 0) + 1, updated_at: new Date().toISOString() });
  }

  async mcp(name: AppTool, args: Record<string, unknown>): Promise<unknown> {
    if (name === 'log_workout') return logWorkout(this.data.tasks, args as Parameters<typeof logWorkout>[1]);
    if (name !== 'manage_app_mode') throw new ToolError('Eso no se puede probar en la demo.');
    this.data.preferences = { ...this.data.preferences, activeMode: { mode: args.mode, until: args.until } };
    return { success: true };
  }

  async push(_notice: AppNotice): Promise<boolean> {
    return false;
  }

  readonly journal: Journal = {
    note: async (entries) => {
      const fresh = newer(this.entries, entries);
      this.entries = [...this.entries.filter(({ id }) => !fresh.some((entry) => entry.id === id)), ...fresh];
      return fresh.length;
    },
    search: async (query) => searchEntries(this.entries, query),
  };
}

function invent(now: Date, timeZone: string): DemoState {
  const today = dayOf(now, timeZone);
  const day = (days: number) => instant(addDays(today, days), 0, 0, timeZone).toISOString();
  const time = (days: number, hh: number, mm = 0) => instant(addDays(today, days), hh, mm, timeZone).toISOString();
  /** Later today, but always today. */
  const later = (hours: number) => {
    const at = new Date(Math.ceil((now.getTime() + hours * HOUR) / (30 * MINUTE)) * 30 * MINUTE);
    return dayOf(at, timeZone) === today ? at.toISOString() : time(0, 23, 45);
  };
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
  const lastMonth = Date.parse(`${addMonths(today, -1)}T18:00:00Z`);

  let count = 0;
  const task = (categoryId: string, title: string, dueDate?: string, extra: Partial<Raw> = {}): Raw => ({
    id: `demo-${(count += 1)}`,
    type: 'task',
    title,
    categoryId,
    status: 'pending',
    priority: 'none',
    version: 1,
    created_at: ago((40 - count) * DAY),
    ...(dueDate ? { dueDate } : {}),
    ...extra,
  });
  const cleaning = (title: string, extra: Partial<Raw> = {}) => task('limpieza', title, undefined, { cycle_id: 'cycle_month', completionHistory: [lastMonth], ...extra });

  /** Finished some days ago, after waiting for some others: without them there would be nothing to look back on. */
  const past = (categoryId: string, title: string, waited: number, ...days: number[]) =>
    task(categoryId, title, undefined, { status: 'completed', created_at: ago((Math.max(...days) + waited) * DAY), completionHistory: days.map((ago) => now.getTime() - ago * DAY) });
  const every = (days: number, from: number, times: number) => Array.from({ length: times }, (_, i) => from + i * days);

  /** An exercise of the gym, done some days ago with a little more weight each time. */
  const lift = (day: 'sup' | 'inf', title: string, targetCount: number, kilos: number, more: number, reps: number) => {
    const days = every(7, day === 'sup' ? 2 : 6, 6).reverse();
    const weightLogs = days.flatMap((back, i) => Array.from({ length: targetCount }, (_, set) => ({ set: set + 1, weightKg: kilos + i * more, reps: set === targetCount - 1 ? reps - 2 : reps, date: ago(back * DAY) })));
    return task('gimnasio', title, undefined, { sectionId: `demo-gym-${day}`, targetCount, cycle_id: 'cycle_week', order: count, created_at: ago(60 * DAY), completionHistory: days.map((back) => now.getTime() - back * DAY), weightLogs });
  };

  const seen = (mediaType: string, title: string, mediaStatus: string, extra: Partial<Raw> = {}) => task('biblioteca_vida', title, undefined, { mediaType, mediaStatus, created_at: ago(80 * DAY), ...extra });

  const tasks = [
    task('uni', 'Devolver el libro de Redes a la biblioteca', day(-3)),
    task('personal', 'Pagar el recibo del seguro', day(-1), { priority: 'high' }),
    task('personal', 'Llamar al taller por la revisión del coche', later(2)),
    task('uni', 'Entregar la práctica 3 de Sistemas Operativos', time(0, 23, 55), { priority: 'high' }),
    task('personal', 'Sacar la basura', later(5), { cycle_id: 'cycle_week', completionHistory: [now.getTime() - 7 * DAY] }),
    task('uni', 'Preparar la presentación de Ingeniería del Software', time(1, 18)),
    task('personal', 'Regalo de cumpleaños para Ane', day(4)),
    task('uni', 'Pedir hora con el tutor del TFG', time(6, 10)),
    task('personal', 'Renovar el DNI', day(21)),
    task('uni', 'Matrícula del segundo cuatrimestre', day(40), { priority: 'high' }),
    task('personal', 'Mirar vuelos a Lisboa'),
    task('personal', 'Cambiar la bombilla del pasillo'),
    task('uni', 'Pasar a limpio los apuntes de Bases de Datos', undefined, { priority: 'high' }),
    task('personal', 'Ordenar las fotos del móvil', undefined, { priority: 'low' }),
    task('citas', 'Dentista, revisión', time(2, 17, 30), { duration: 45, locationName: 'Clínica del centro' }),
    task('citas', 'Cena con Jon y Maider', time(3, 21, 30), { duration: 120 }),
    task('citas', 'Examen de Bases de Datos', time(17, 9), { duration: 180, locationName: 'Aula 1.3' }),
    task('compras', 'Leche'),
    task('compras', 'Huevos'),
    task('compras', 'Café'),
    task('compras', 'Plátanos'),
    task('compras', 'Papel de cocina'),
    task('compras', 'Arroz', undefined, { status: 'completed', completionHistory: [now.getTime() - 2 * DAY] }),
    cleaning('Lavar las sábanas'),
    cleaning('Limpiar el baño a fondo'),
    cleaning('Fregar la cocina'),
    cleaning('Aspirar toda la casa'),
    cleaning('Limpiar la nevera'),
    cleaning('Limpiar los cristales'),
    past('personal', 'Regar las plantas', 0, ...every(4, 2, 80)),
    past('personal', 'Llamar a la abuela', 0, ...every(7, 3, 42)),
    past('uni', 'Entregar la práctica 2 de Sistemas Operativos', 11, 8),
    past('uni', 'Estudiar el tema 4 de Redes', 5, 6),
    past('personal', 'Pasar la ITV', 64, 5),
    past('uni', 'Hacer los ejercicios de Estadística', 2, 4),
    past('uni', 'Presentar el trabajo de Bases de Datos', 20, 37),
    past('uni', 'Exámenes de junio', 30, 196, 192, 189, 185, 182),
    past('personal', 'Mudanza', 40, 113, 112, 112, 111, 110, 110, 109),
    seen('series', 'Severance', 'in_progress', { mediaSeasonEpisode: 'T2 E4', mediaPlatform: 'Apple TV+' }),
    seen('book', 'El problema de los tres cuerpos', 'in_progress', { mediaSeasonEpisode: 'Pág. 140 / 408' }),
    seen('series', 'The Bear', 'want_to_watch', { mediaRecommendedBy: 'Maider' }),
    seen('movie', 'Dune: parte dos', 'want_to_watch'),
    seen('book', 'Sapiens', 'completed', { mediaRating: 4, completionHistory: [now.getTime() - 40 * DAY] }),
    lift('sup', 'Press de banca', 4, 45, 2.5, 10),
    lift('sup', 'Jalón al pecho', 3, 40, 2.5, 12),
    lift('sup', 'Press militar', 3, 25, 1, 10),
    lift('sup', 'Curl de bíceps', 3, 10, 1, 12),
    lift('inf', 'Sentadilla', 4, 60, 5, 8),
    lift('inf', 'Prensa', 3, 100, 10, 10),
    lift('inf', 'Curl femoral', 3, 30, 2.5, 12),
    lift('inf', 'Gemelos', 4, 50, 5, 15),
  ];

  const quota = (agent: AgentQuota['agent'], window: string, usedPercent: number, hours: number): AgentQuota => ({ agent, window, usedPercent, resetsAt: new Date(now.getTime() + hours * HOUR).toISOString() });
  const repo = (name: string, extra: Partial<RepoState> = {}): RepoState => ({ name, url: `https://github.com/ejemplo/${name}`, ci: 'ok', prs: 0, alerts: 0, project: name, ...extra });
  const home: PcReport = {
    device: { id: 'demo-casa', name: 'PC de casa', kind: 'sobremesa', always: true },
    version: '1.0.0',
    load: { cpu: 34, memory: 52 },
    projects: ['tfg-robot', 'gestor-notas', 'practicas-so'],
    can: ['open', 'volume', 'media', 'lock', 'screenshot', 'notify', 'sleep', 'shutdown', 'wake'],
    tools: ['whatsapp', 'browse'],
    whatsapp: {
      recent: [{ phone: '+34600000101', name: 'Javi' }, { phone: '+34600000102', name: 'Leire' }],
      waiting: [
        { phone: '+34600000102', name: 'Leire', since: ago(52 * HOUR), last: ago(50 * HOUR), texts: 1, audios: 3, seconds: 245, due: ago(20 * HOUR) },
        { phone: '+34600000103', name: 'Mikel', since: ago(HOUR), last: ago(HOUR), texts: 1, audios: 0, seconds: 0, asks: true, due: new Date(now.getTime() + 5 * HOUR).toISOString() },
      ],
    },
    tasks: [
      { id: 'demo-ia-1', agent: 'claude', goal: 'Arreglar los tests que fallan en gestor-notas', project: 'gestor-notas', status: 'running', runAt: null },
      { id: 'demo-ia-2', agent: 'codex', goal: 'Añadir pruebas al analizador de la práctica 2', project: 'practicas-so', status: 'done', runAt: null, answer: 'He añadido 14 pruebas y pasan todas.', finishedAt: ago(3 * HOUR) },
    ],
    sessions: [
{ id: 'demo-sesion-1', agent: 'claude', project: 'tfg-robot', goal: 'Planificador de rutas con obstáculos', state: 'waiting', why: 'question', ask: '¿Sigo con los obstáculos que se mueven o prefieres probarlo antes?', options: ['Sigue con ellos', 'Lo pruebo antes'], last: 'El planificador ya evita obstáculos fijos.', updatedAt: ago(25 * MINUTE) },
      { id: 'demo-sesion-2', agent: 'claude', project: 'gestor-notas', goal: 'Pasar las notas a la base de datos nueva', state: 'waiting', why: 'permission', ask: 'Ejecutar: npm run db:migrate', permission: 'demo-permiso', last: 'La migración está lista.', updatedAt: ago(2 * MINUTE) },
      { id: 'demo-sesion-3', agent: 'codex', project: 'practicas-so', goal: 'Documentar el analizador', state: 'stopped', why: 'quota', left: { done: 3, total: 7, next: 'Ejemplos de uso' }, resetsAt: new Date(now.getTime() + 3 * HOUR).toISOString(), last: 'Llevo la mitad de los módulos.', updatedAt: ago(70 * MINUTE) },
      { id: 'demo-sesion-4', agent: 'claude', project: 'gestor-notas', goal: 'Arreglar el botón de exportar', state: 'waiting', why: 'done', last: 'Arreglado: exporta también las notas archivadas. He añadido una prueba.', updatedAt: ago(5 * HOUR) },
    ],
    quotas: [
      quota('claude', '5 horas', 81, 2), quota('claude', 'semana', 64, 60),
      quota('codex', '5 horas', 22, 3), quota('codex', 'semana', 35, 80),
      quota('antigravity', 'semana', 9, 30),
    ],
    repos: [repo('gestor-notas', { ci: 'failing', since: ago(26 * HOUR), prs: 2, alerts: 1 }), repo('tfg-robot', { prs: 1 }), repo('practicas-so', { ci: 'none' })],
  };
  const laptop: PcReport = {
    device: { id: 'demo-portatil', name: 'Portátil', kind: 'portatil' },
    version: '1.0.0',
    load: { cpu: 6, memory: 41, battery: { percent: 47, charging: false } },
    projects: ['tfg-robot'],
    can: ['open', 'volume', 'lock', 'notify'],
  };
  let plates = 0;
  const plate = (moment: Moment, kcal: number, protein: number, text: string, ...days: number[]): DietMeal => ({ id: `demo-plato-${(plates += 1)}`, days, moment, text, kcal, protein });
  const diet: Diet = {
    id: 'demo-dieta',
    name: 'Definición',
    from: addDays(today, -24),
    kcal: 2000,
    protein: 130,
    notes: 'Dos litros de agua al día. Los sábados, una comida libre.',
    meals: [
      plate('desayuno', 390, 18, 'Avena (50 g) con leche, plátano y nueces', 1, 3, 5),
      plate('desayuno', 370, 19, 'Dos tostadas integrales con tomate y un huevo', 2, 4),
      plate('desayuno', 430, 22, 'Tortitas de avena con yogur y fruta', 6, 7),
      plate('media_manana', 150, 4, 'Una pieza de fruta y un puñado de almendras'),
      plate('comida', 690, 36, 'Lentejas estofadas con verduras y ensalada', 1, 4),
      plate('comida', 730, 50, 'Pollo a la plancha (180 g) con arroz integral y brócoli', 2, 5),
      plate('comida', 710, 40, 'Pasta integral (90 g) con carne picada y tomate', 3),
      plate('comida', 740, 42, 'Arroz con pollo y verduras', 6, 7),
      plate('merienda', 200, 17, 'Yogur griego con frutos rojos'),
      plate('cena', 530, 34, 'Tortilla francesa con ensalada y pan integral'),
      plate('cena', 560, 42, 'Pavo (150 g) salteado con verduras y patata cocida', 1, 2, 3, 4, 5),
    ],
  };
  /** Three weeks of eating: the diet most of the time, the weekend his own way, and some days he forgets to say it. */
  const eaten = Array.from({ length: 21 }, (_, back) => 20 - back).flatMap((back) => {
    const date = addDays(eatenAt(now, timeZone).day, -back);
    if (back === 6 || back === 13) return [];
    const [weekend, tired] = [['Fri', 'Sat'].includes(new Date(`${date}T12:00:00Z`).toUTCString().slice(0, 3)), back % 5 === 2];
    const noted = (moment: Moment, text: string, kcal: number, protein: number, planned?: string): Meal[] => {
      const at = timeOf(moment, now, timeZone, date);
      return back === 0 && at >= now ? [] : [{ id: `demo-comida-${back}-${moment}-${kcal}`, at: at.toISOString(), moment, text, kcal, protein, about: true, ...(planned ? { planned } : {}) }];
    };
    return lookOne(date, { meals: [], diets: [diet] }, timeZone).slots.flatMap(({ moment, options }) => {
      const { id, text, kcal, protein } = options[back % options.length]!;
      if (moment === 'cena' && back === 9) return [];
      if (moment === 'cena' && weekend) return [...noted(moment, 'Hamburguesa con patatas', 1050, 45), ...noted(moment, 'Una cerveza', 150, 1)];
      if (moment === 'cena' && tired) return noted(moment, 'Pizza', 940, 38);
      if (moment === 'desayuno' && back % 4 === 3) return noted(moment, 'Café con leche', 90, 5);
      if ((moment === 'media_manana' || moment === 'merienda') && back % 3 === 1) return [];
      return noted(moment, text, kcal!, protein!, id);
    });
  });
  const line = (kind: Movement['kind'], days: number, total: number, extra: Partial<Movement>): Movement => ({ id: `demo-cuenta-${kind}-${days}`, at: time(-days, 18), kind, total, ...extra });
  const fuel = (days: number, litros: number, euros: number, kilometros: number): LogEntry => ({ id: `demo-gasolina-${days}`, at: time(-days, 18, 40), values: { litros, euros, kilometros } });
  const SUBJECTS = ['Redes', 'TFG', 'Sistemas Operativos', 'Bases de Datos'];
  /** Two months studying most days, always the same ones. */
  const study = Array.from({ length: 60 }, (_, i) => i + 1)
    .filter((days) => days % 7 !== 3 && days % 5 !== 4)
    .map((days): LogEntry => ({ id: `demo-estudio-${days}`, at: time(-days, 19), values: { asignatura: SUBJECTS[((days * 7) % 11) % 4]!, tiempo: 45 + ((days * 13) % 7) * 15 } }))
    .reverse();
  /** Something of a day in his journal, as the app keeps it. */
  const dated = (kind: string, days: number, text: string, data: object): JournalEntry => ({ id: `${kind}-${addDays(today, -days)}`, kind, at: time(-days, 12), text, data: { date: addDays(today, -days), ...data }, updatedAt: time(-days, 12) });
  const weigh = (days: number, weight: number, waist?: number) => dated('body', days, `Peso ${String(weight).replace('.', ',')} kg${waist ? ` · Cintura ${waist} cm` : ''}`, { weight, ...(waist ? { waist } : {}) });
  const felt = (days: number, score: number, label: string, factors: string[] = [], note = '') => dated('mood', days, [`Ánimo: ${label}`, ...factors, note].filter(Boolean).join(' · '), { score, label, factors, ...(note ? { note } : {}) });
  const talked = (days: number, him: string, her: string): JournalEntry[] => [dated('talk', days, him, { role: 'user', channel: 'web' }), { ...dated('talk', days, her, { role: 'helen', channel: 'web' }), id: `talk-demo-${days}` }];
  /** A mail of so many hours ago. */
  const post = (id: string, kind: MatterKind, who: string, address: string, hours: number) => ({ id: `demo-correo-${id}`, account: 'yo@example.com', kind, who, address, at: ago(hours * HOUR) });
  const doc = (name: Parameters<typeof docId>[0], helen: object): Raw => ({ id: docId(name), version: 1, helen });
  const list = (id: string, name: string, extra: Partial<Raw> = {}): Raw => ({ id, name, version: 1, ...extra });

  return {
    tasks,
    lists: [
      list('compras', 'Compras', { order: 0 }),
      list('personal', 'Personal', { order: 1 }),
      list('uni', 'Universidad', { order: 2 }),
      list('citas', 'Citas', { order: 3, listType: 'events' }),
      list('limpieza', 'Limpieza', { order: 4 }),
      list('gimnasio', 'Gimnasio', { order: 5 }),
      list('biblioteca_vida', 'Biblioteca de vida', { order: 6, listType: 'library' }),
      // A mail that looks like it closes a task: it waits under it for his yes.
      doc('threads', {
        proposals: tasks.filter(({ title }) => title === 'Pagar el recibo del seguro').map(({ id, title }) => ({ id: 'demo-cabo', target: `task:${id}`, title, at: ago(2 * HOUR), clue: { id: 'demo-pista', source: 'correo', kind: 'pago', from: 'avisos@seguros.example', who: 'Seguros del Norte', text: 'pago recibido', said: 'pago recibido de Seguros del Norte' } })),
      }),
      doc('chat', {
        turns: [
          { id: 'demo-turno-1', at: time(-1, 19, 12), channel: 'alexa', role: 'user', text: 'apunta leche y huevos' },
          { id: 'demo-turno-2', at: time(-1, 19, 12), channel: 'alexa', role: 'helen', text: 'Leche y huevos, a la compra.' },
        ],
        usage: { day: today, tokens: 0 },
      } satisfies ChatDoc),
      doc('memory', {
        facts: [
          { id: 'demo-dato-1', text: 'Estudia informática y está con el TFG', at: ago(30 * DAY) },
          { id: 'demo-dato-2', text: 'No le gusta el pescado', at: ago(20 * DAY) },
          { id: 'demo-dato-3', text: 'Los martes por la tarde tiene prácticas', at: ago(9 * DAY) },
        ],
      } satisfies MemoryDoc),
      doc('lessons', { ...NO_LESSONS, lessons: [{ id: 'demo-leccion-1', text: 'Cuando dices que has quedado con alguien, es una cita y no una tarea', from: 'he quedado con jon el viernes a las nueve', at: ago(6 * DAY) }] } satisfies LessonsDoc),
      doc('meals', { meals: eaten } satisfies MealsDoc),
      doc('diet', { diets: [diet] }),
      doc('contacts', {
        contacts: [
          { id: 'demo-contacto-1', name: 'Iker', role: 'peluquero', phone: '+34600111222', whatsapp: true },
          { id: 'demo-contacto-2', name: 'Clínica del centro', role: 'dentista', phone: '+34943000111' },
        ],
      }),
      doc('money', {
        ...NO_MONEY,
        cap: 30_000,
        fixed: [
          { id: 'demo-fijo-1', kind: 'gasto', total: 599, what: 'Spotify', category: 'ocio', account: 'Banco', every: 'month', from: dayOf(now.getTime() - 40 * DAY, timeZone), times: 0 },
          { id: 'demo-fijo-2', kind: 'ingreso', total: 2000, what: 'La paga', account: 'Efectivo', every: 'week', from: dayOf(now.getTime() - 9 * DAY, timeZone), times: 0 },
        ],
        goals: [{ id: 'demo-meta-1', name: 'Viaje', total: 50_000, by: addMonths(dayOf(now, timeZone), 6) }],
        accounts: [...NO_MONEY.accounts, 'Viaje'],
        movements: [
          line('ajuste', 40, 0, { account: 'Efectivo', total: 6000 }),
          line('compra', 38, 8800, { who: 'Proveedor', cards: [{ value: 1000, count: 6 }, { value: 2000, count: 2 }], account: 'Ahorros' }),
          line('venta', 33, 2000, { who: 'Maider', cards: [{ value: 1000, count: 2 }], account: 'Banco' }),
          line('venta', 24, 2000, { who: 'Jon', cards: [{ value: 2000, count: 1 }], paid: 0 }),
          line('compra', 12, 8800, { who: 'Proveedor', cards: [{ value: 2500, count: 2 }, { value: 2000, count: 1 }, { value: 500, count: 6 }], paid: 5000, account: 'Efectivo' }),
          line('venta', 9, 1500, { who: 'Ane', cards: [{ value: 1000, count: 1 }, { value: 500, count: 1 }], account: 'Efectivo' }),
          line('gasto', 3, 3890, { what: 'La compra de la semana', category: 'compra', account: 'Banco' }),
          line('venta', 2, 4500, { who: 'Ane', cards: [{ value: 2500, count: 1 }, { value: 2000, count: 1 }], paid: 2000, account: 'Efectivo' }),
          line('cobro', 1, 1000, { who: 'Jon', account: 'Efectivo' }),
          line('traspaso', 5, 12_000, { account: 'Ahorros', to: 'Viaje' }),
          line('gasto', 1, 1250, { what: 'Menú del día', category: 'comida', account: 'Efectivo' }),
        ],
      } satisfies Money),
      doc('logs', {
        books: [
          {
            id: 'demo-gasolina',
            name: 'Gasolina',
            fields: [{ key: 'litros', name: 'Litros', type: 'numero', unit: 'l' }, { key: 'euros', name: 'Euros', type: 'euros' }, { key: 'kilometros', name: 'Kilómetros', type: 'numero', unit: 'km', sum: false }],
            entries: [fuel(58, 38.2, 57.6, 42_310), fuel(47, 41, 62.3, 42_935), fuel(35, 36.5, 54.4, 43_490), fuel(26, 40.1, 60.9, 44_120), fuel(14, 37.8, 56.3, 44_705), fuel(4, 39.4, 58.1, 45_330)],
          },
          {
            id: 'demo-estudio',
            name: 'Estudio',
            fields: [{ key: 'asignatura', name: 'Asignatura', type: 'texto' }, { key: 'tiempo', name: 'Tiempo', type: 'minutos' }],
            goal: { field: 'tiempo', amount: 480, per: 'week', way: 'al_menos' },
            entries: study,
          },
        ],
      } satisfies { books: LogBook[] }),
      doc('inbox', {
        matters: [
          { ...post('netflix', 'suscripcion', 'Netflix', 'info@account.netflix.com', 6), what: 'Se renueva tu plan Estándar', amount: 1399, due: addDays(today, 2), link: 'https://www.netflix.com/account' },
          { ...post('github', 'invitacion', 'Ane', 'noreply@github.com', 3), what: 'Te invita al repositorio apuntes-redes', link: 'https://github.com/ane/apuntes-redes/invitations' },
          { ...post('luz', 'factura', 'Iberdrola', 'facturas@iberdrola.es', 28), what: 'La factura de la luz', amount: 4162, due: addDays(today, 5) },
          { ...post('matricula', 'plazo', 'Secretaría', 'secretaria@universidad.example', 50), what: 'Se cierra la matrícula del segundo cuatrimestre', due: addDays(today, 9) },
          { ...post('nerea', 'respuesta', 'Nerea', 'nerea@universidad.example', 20), what: 'Te pregunta si el jueves te va bien la tutoría' },
          { ...post('paquete', 'entrega', 'Amazon', 'envios@amazon.es', 31), what: 'Llega el teclado', due: today, outcome: 'Archivado', doneAt: ago(30 * HOUR), alone: true },
        ],
        rules: [{ id: 'demo-regla-1', from: '@amazon.es', who: 'Amazon', kind: 'entrega', do: 'archivar' }],
        seen: {},
        at: ago(70 * MINUTE),
      } satisfies InboxDoc),
      doc('signups', {
        items: [
          { key: 'fototeca', site: 'Fototeca', domain: 'fototeca.example', user: 'alex@ejemplo.es', kind: 'new', at: ago(3 * HOUR), state: 'open', fresh: true, told: true },
          { key: 'cursosya', site: 'Cursos Ya', domain: 'cursos.example', user: 'alex@ejemplo.es', kind: 'new', at: ago(900 * HOUR), state: 'open' },
        ],
        looked: {},
      } satisfies SignupsDoc),
      doc('cleanup', {
        at: ago(2 * HOUR),
        people: {},
        counts: { 'alex@ejemplo.es': { unread: 11_214, recent: 34 } },
        piles: (
          [
            ['promos', 'Promociones de hace más de un mes', 'trash', 6240, 'Tienda Norte', 'ofertas@tiendanorte.example', 'Solo hoy: 40 % en todo'],
            ['social', 'Redes sociales de hace más de dos semanas', 'trash', 2180, 'Red Social', 'avisos@redsocial.example', 'Tienes 12 notificaciones nuevas'],
            ['codes', 'Códigos de verificación caducados', 'trash', 410, 'Banca Ejemplo', 'no-reply@acceso.example', 'Tu código de verificación'],
            ['from:boletin@cursos.example', 'Cursos Ya', 'trash', 320, 'Cursos Ya', 'boletin@cursos.example', 'Tu curso te espera'],
            ['old', 'Lo demás sin leer de hace más de un año', 'archive', 1900, 'Asociación', 'info@asociacion.example', 'Convocatoria de la asamblea'],
          ] as const
        ).map(([key, title, what, count, from, address, subject]) => ({
          key, title, do: what, count, q: '', days: 30, guard: what === 'trash', account: 'alex@ejemplo.es',
          examples: [{ from, subject }],
          senders: [{ address, name: from, count: 40 }, { address: `otro-${address}`, name: `${from} (otra lista)`, count: 12 }],
          ...(key.startsWith('from:') ? { leave: { url: 'https://cursos.example/baja', oneClick: true as const } } : {}),
        })),
        lots: [],
        rules: [],
      } satisfies CleanupDoc),
      doc('grades', {
        ...NO_UNI,
        subjects: [
          { id: 'demo-asig-1', name: 'Redes', parts: [{ name: 'Parcial', weight: 30, score: 6.5 }, { name: 'Prácticas', weight: 30, score: 8 }, { name: 'Final', weight: 40 }], bring: ['calculadora', 'carné'] },
          { id: 'demo-asig-2', name: 'Sistemas', parts: [{ name: 'Trabajo', weight: 50, score: 7 }, { name: 'Final', weight: 50 }] },
        ],
        exams: [{ id: 'demo-examen-1', subject: 'Redes', type: 'examen', what: 'final', day: addDays(today, 19), time: '09:00', room: 'Aula 2.4', bring: ['calculadora', 'carné'] }],
        domains: ['universidad.example'],
      } satisfies UniDoc),
      doc('trips', {
        trips: [{ id: 'demo-viaje-1', name: 'Lisboa', from: addDays(today, 24), to: addDays(today, 28), leave: '07:30', packing: [{ id: 'a', name: 'DNI', done: true }, { id: 'b', name: 'Cargador' }], bookings: [{ id: 'a', name: 'Vuelo a Lisboa', url: 'https://ejemplo.es/vuelo' }], sky: [] }],
      } satisfies TripsDoc),
      doc('spots', {
        ...NO_SPOTS,
        spots: [
          { id: 'demo-sitio-1', name: 'la biblioteca', type: 'estudio', lat: 43.31, lon: -2.01, radius: 150, last: ago(26 * HOUR) },
          { id: 'demo-sitio-2', name: 'el gimnasio', type: 'deporte', lat: 43.32, lon: -1.98, radius: 120, last: ago(50 * HOUR) },
        ],
        car: { at: ago(4 * HOUR), note: 'Planta 2, plaza 14' },
      } satisfies SpotsDoc),
      doc('lives', {
        items: [
          { id: 'demo-vida-1', who: 'Ane', kind: 'regalo', text: 'un libro de cocina japonesa', at: ago(9 * DAY) },
          { id: 'demo-vida-2', who: 'Jon', kind: 'promesa', text: 'pasarle las fotos del viaje', date: addDays(today, 2), at: ago(3 * DAY) },
        ],
      } satisfies { items: Life[] }),
      doc('failures', {
        ...NO_FAILURES,
        next: 2,
        list: [
          {
            id: 'demo-fallo-1', n: 1, at: ago(30 * HOUR), last: ago(30 * HOUR), count: 1, kind: 'dicho', key: 'dicho:demo', status: 'por_comprobar', since: ago(6 * HOUR),
            what: 'Me has dicho que fallé con «pon leche en la lista de casa».',
            why: 'Lo apunté en la compra y querías la lista «Casa».',
            convo: [{ role: 'user', text: 'pon leche en la lista de casa' }, { role: 'helen', text: 'Leche, a la compra.' }],
            did: [],
          },
        ],
      } satisfies FailuresDoc),
      doc('house', {
        ...NO_HOUSE,
        chores: [{ id: 'demo-casa-1', what: 'las plantas', every: 4, last: addDays(today, -1) }],
        trash: [{ id: 'demo-casa-2', what: 'orgánico', days: [1, 4] }],
        loans: [{ id: 'demo-casa-3', what: 'el taladro', who: 'Jon', at: addDays(today, -12) }],
        facts: [{ id: 'demo-casa-4', what: 'tóner', value: 'TN-2420' }],
      } satisfies HouseDoc),
      doc('watches', {
        watches: [{ id: 'demo-web-1', what: 'que salgan las notas de Redes', url: 'https://ejemplo.es/notas', every: 'hour', checkedAt: ago(40 * MINUTE), last: 'Todavía no están publicadas', status: 'watching' }],
      } satisfies { watches: Watch[] }),
      doc('whatsapp', {
        talks: [
          {
            id: '+34600000101',
            name: 'Javi',
            at: ago(HOUR),
            lines: [
              { id: 'd1', mine: true, text: '¿Quedamos mañana en la biblioteca?', at: ago(2 * HOUR) },
              { id: 'd2', text: 'Vale, a las 10. ¿Llevas tú los apuntes de redes?', at: ago(HOUR) },
            ],
          },
        ],
      } satisfies WhatsAppDoc),
      doc('pc', { devices: { 'demo-casa': { report: home, at: now.toISOString() }, 'demo-portatil': { report: laptop, at: ago(5 * HOUR) } }, jobs: [] } satisfies PcDoc),
    ],
    sections: [
      { id: 'demo-gym-sup', listId: 'gimnasio', name: 'Día 1: Tren superior', order: 0 },
      { id: 'demo-gym-inf', listId: 'gimnasio', name: 'Día 2: Tren inferior', order: 1 },
    ],
    preferences: { timeZone },
    journal: [
      weigh(42, 75.9, 84), weigh(37, 75.7), weigh(33, 75.6), weigh(30, 75.5, 83), weigh(24, 75.3), weigh(19, 75.1), weigh(14, 75), weigh(10, 74.9), weigh(7, 74.8, 82), weigh(3, 74.5), weigh(0, 74.3),
      felt(12, 4, 'Bien'), felt(11, 3, 'Tranquilo'), felt(9, 1, 'Regular', ['Trabajo'], 'dos entregas el mismo día'), felt(8, 4, 'Bien', ['Social']), felt(6, 4, 'Bien', ['Ejercicio']), felt(5, 2, 'Cansado', ['Sueño'], 'he dormido poco'), felt(4, 4, 'Bien'), felt(2, 5, 'Increíble', ['Familia'], 'cena en casa'), felt(1, 3, 'Tranquilo'),
      ...talked(26, 'he quedado con iker el jueves a las cinco para lo del piso', 'Apuntado: el jueves a las cinco, con Iker.'),
      ...talked(47, 'el dentista me ha dicho que vuelva dentro de seis meses', 'Vale, te aviso en seis meses para que pidas hora.'),
    ],
  };
}
