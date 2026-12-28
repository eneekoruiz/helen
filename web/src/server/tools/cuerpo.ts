/**
 * His weight, his measures and how he is: one entry a day of each in the journal of Recordatorios, the ones its own
 * screens show. She tells the figure and the change, and never whether it is good or bad.
 */
import { capital } from '../../lib/diet.ts';
import { listed } from '../../lib/money.ts';
import { healthLimit } from '../../lib/cuerpo.ts';
import { own, type Context } from '../context.ts';
import { readCuerpo, setPrefs, setWater, unwatchAllergen, watchAllergen } from '../cuerpo.ts';
import { mentions } from '../extras/shared.ts';
import { figure as figureOf, readSpots } from '../spots.ts';
import { after, type JournalEntry } from '../recordatorios.ts';
import { addDays, dayOf, daysBetween, instant, sayDay, startOfDay } from '../time.ts';
import { ToolError, type HelenTool, type ToolOutcome } from '../tool.ts';
import { fold, understandSpan, type Span } from '../when.ts';
import { dayThen, hisNumbers } from './entreno.ts';

/** In the order of the app: its field, its name, the unit and between which figures it is one. */
const MEASURES = {
  peso: ['weight', 'Peso', 'kg', 20, 400],
  cintura: ['waist', 'Cintura', 'cm', 20, 300],
  pecho: ['chest', 'Pecho', 'cm', 20, 300],
  brazo: ['arm', 'Brazo', 'cm', 10, 100],
  cadera: ['hip', 'Cadera', 'cm', 20, 300],
  muslo: ['thigh', 'Muslo', 'cm', 20, 150],
  grasa: ['bodyFat', 'Grasa', '%', 1, 80],
  musculo: ['muscleMass', 'Masa Muscular', 'kg', 5, 200],
} as const;
type Measure = keyof typeof MEASURES;
const KEYS = Object.keys(MEASURES) as Measure[];

/** The five of the app, the worst one last, with the words he uses. */
const FACES = { genial: [5, 'Increíble'], bien: [4, 'Bien'], normal: [3, 'Tranquilo'], cansado: [2, 'Cansado'], mal: [1, 'Regular'] } as const;
const REASONS = ['trabajo', 'sueño', 'ejercicio', 'nutrición', 'familia', 'dinero', 'social', 'salud'];

interface Args extends Partial<Record<Measure, number>> {
  hacer: 'apuntar' | 'ver' | 'alergeno' | 'agua' | 'preferencias' | 'propuestas';
  alergeno?: string;
  quitar?: boolean;
  autor?: string;
  agua_ml?: number;
  objetivo?: 'mantener' | 'perder' | 'ganar';
  cucharada_g?: number;
  vaso_ml?: number;
  punado_g?: number;
  descanso_segundos?: number;
  animo?: keyof typeof FACES;
  motivos?: string[];
  nota?: string;
  cuando?: string;
  que?: Measure | 'medidas' | 'animo' | 'pasos';
}

const figure = (value: number): string => value.toLocaleString('es-ES', { maximumFractionDigits: 2 });
/** "74,3 kg", "cintura 82 cm". */
const say = (key: Measure, value: number, named = key !== 'peso'): string => `${named ? `${MEASURES[key][1].toLowerCase()} ` : ''}${figure(value)} ${MEASURES[key][2]}`;
/** "cansado, sueño, he dormido poco". */
const sayMood = ({ label, factors = [], note }: JournalEntry['data']): string => [label, ...factors].join(', ').toLowerCase() + (note ? `, ${note}` : '');

async function note(args: Args, ctx: Context): Promise<ToolOutcome> {
  const { animo, motivos = [], nota = '', cuando } = args;
  const today = dayOf(ctx.now, ctx.timeZone);
  const day = cuando ? dayOf(dayThen(cuando, ctx), ctx.timeZone) : today;
  const said = hisNumbers(ctx);
  const fresh = KEYS.flatMap((key) => (args[key] !== undefined && said(args[key]) ? [[key, Math.round(args[key] * 100) / 100] as const] : []));
  if (!fresh.length && !animo) throw new ToolError('Falta la cifra o cómo está. Pregúntaselo: no te la inventes.');

  const { journal } = ctx.store;
  // The app dates them at noon of wherever he was.
  const old = (await journal.search({ kind: 'body,mood', from: startOfDay(addDays(day, -1), ctx.timeZone), to: startOfDay(addDays(day, 2), ctx.timeZone) })).filter(({ data }) => data.date === day);
  const [body, mood] = ['body', 'mood'].map((kind) => old.find((entry) => entry.kind === kind));
  const at = instant(day, 12, 0, ctx.timeZone).toISOString();
  const words = nota.trim();
  const entries: JournalEntry[] = [];
  if (fresh.length) {
    const [id, updatedAt] = [body?.id ?? `body-${day}`, after(body?.updatedAt)];
    const data: JournalEntry['data'] = { ...body?.data, ...Object.fromEntries(fresh.map(([key, value]) => [MEASURES[key][0], value])), ...(words && !animo ? { notes: words } : {}), id, date: day, createdAt: updatedAt };
    const measures = KEYS.map((key) => MEASURES[key]).filter(([field]) => data[field] > 0).map(([field, name, unit]) => `${name} ${String(data[field]).replace('.', ',')} ${unit}`);
    entries.push({ id, kind: 'body', at: body?.at ?? at, text: [...measures, data.notes].filter(Boolean).join(' · '), data, updatedAt });
  }
  if (animo) {
    const [score, label] = FACES[animo];
    const updatedAt = after(mood?.updatedAt);
    const before: string = mood?.data.note ?? '';
    const factors: string[] = motivos.length ? motivos.map(capital) : (mood?.data.factors ?? []);
    // The app has one a day: how he is now takes the place of how he was, and what he told stays.
    const told = words && !before.includes(words) ? [before, words].filter(Boolean).join('. ') : before;
    const data = { ...mood?.data, date: day, score, label, factors, loggedAt: updatedAt, ...(told ? { note: told } : {}) };
    entries.push({ id: `mood-${day}`, kind: 'mood', at: mood?.at ?? at, text: [`Ánimo: ${label}`, ...factors, told].filter(Boolean).join(' · '), data, updatedAt });
  }
  if (!(await ctx.docs.keep(entries, old))) throw new ToolError('Su Recordatorios todavía no puede guardar el peso ni el ánimo desde aquí: no se ha apuntado. Díselo.');

  const instead = ([key, value]: (typeof fresh)[number]) => {
    const was = body?.data[MEASURES[key][0]];
    return `${say(key, value)}${was > 0 && was !== value ? ` en vez de ${figure(was)}` : ''}`;
  };
  const when = day === today ? '' : `${sayDay(day, today)}, `;
  const moods = entries.filter(({ kind }) => kind === 'mood').map(({ data }) => sayMood(data));
  const cards: ToolOutcome['cards'] = [
    { kind: 'lines', title: `Apuntado${when && `: ${when.slice(0, -2)}`}`, lines: [...fresh.map(([key, value]) => ({ name: MEASURES[key][1], value: say(key, value, false) })), ...moods.map((note) => ({ name: 'Ánimo', note }))], place: animo ? 'animo' : 'peso' },
  ];
  const done = `Apuntado: ${when}${listed([...fresh.map(instead), ...moods.map((words) => `ánimo ${words}`)])}.`;
  // How he is deserves an answer of hers, not a receipt.
  return { result: { resumen: done, se_puede_deshacer: true }, cards, ...(animo ? {} : { done }) };
}

interface Point {
  day: string;
  value: number;
}

/** "0,5 menos". */
function change(from: Point, to: Point): string {
  const by = Math.round((to.value - from.value) * 100) / 100;
  return by ? `${figure(Math.abs(by))} ${by < 0 ? 'menos' : 'más'}` : 'lo mismo';
}

/** The last one and the change in a week and in a month. With nothing around those days, since the one before. */
function latest(key: Measure, [now, ...rest]: [Point, ...Point[]], today: string, named?: boolean): string {
  const gap = ({ day }: Point) => daysBetween(day, now.day);
  const near = (days: number, margin: number) => rest.filter((point) => Math.abs(gap(point) - days) <= margin).sort((a, b) => Math.abs(gap(a) - days) - Math.abs(gap(b) - days))[0];
  const ago = (days: number) => (days === 7 ? 'una semana' : days > 27 && days < 32 ? 'un mes' : `${days} días`);
  const changes = [near(7, 3), near(30, 6)].flatMap((point) => (point ? [`${change(point, now)} que ${ago(gap(point))} antes`] : []));
  if (!changes.length && rest[0]) changes.push(`${change(rest[0], now)} que ${sayDay(rest[0].day, today)}`);
  return `${sayDay(now.day, today)}, ${say(key, now.value, named)}${changes.length ? `: ${listed(changes)}` : ''}`;
}

function spanOf(cuando: string | undefined, { now, timeZone }: Context): Span | null {
  const span = cuando ? understandSpan(cuando, { now, timeZone, past: true }) : null;
  if (cuando && !span) throw new ToolError(`No se entiende el periodo «${cuando}». Prueba con «este mes» o «noviembre».`);
  return span;
}

async function figures(que: Measure | 'medidas', cuando: string | undefined, ctx: Context): Promise<ToolOutcome> {
  const today = dayOf(ctx.now, ctx.timeZone);
  const span = spanOf(cuando, ctx);
  const kept = await ctx.store.journal.search({ kind: 'body', limit: 500 });
  const points = (key: Measure): Point[] => kept.filter(({ data }) => data.date && data[MEASURES[key][0]] > 0).map(({ data }) => ({ day: data.date, value: data[MEASURES[key][0]] }));
  const have = KEYS.map((key) => ({ key, all: points(key) })).filter(({ all }) => all.length) as Array<{ key: Measure; all: [Point, ...Point[]] }>;
  if (!have.length) return { result: { nada: 'peso ni medidas' }, done: 'No tienes apuntado ni el peso ni ninguna medida.' };
  if (que === 'medidas') {
    const lines = have.map(({ key, all }) => ({ name: MEASURES[key][1], note: capital(latest(key, all, today, false)) }));
    const done = `Lo último: ${listed(have.map(({ key, all: [now] }) => say(key, now.value, true)))}.`;
    return { result: { resumen: done, medidas: lines.map(({ name, note }) => `${name}: ${note}`) }, cards: [{ kind: 'lines', title: 'Tus medidas', lines, place: 'peso' }], done };
  }
  const [, name] = MEASURES[que];
  const all = have.find(({ key }) => key === que)?.all;
  if (!all) return { result: { nada: name }, done: `De ${name.toLowerCase()} no tienes nada apuntado.` };
  const [from, to] = span ? [span.from, span.to].map((at) => dayOf(at, ctx.timeZone)) as [string, string] : ['', '~'];
  const inside = all.filter(({ day }) => day >= from && day < to);
  const [last, first] = [inside[0], inside.at(-1)];
  const on = ({ day, value }: Point) => `${sayDay(day, today)}, ${say(que, value)}`;
  const away = ({ day }: Point) => (day < from ? daysBetween(day, from) : daysBetween(to, day));
  const done = capital(
    !span
      ? `${latest(que, all, today)}.`
      : !last || !first
        ? `en esos días no hay nada apuntado. Lo más cercano: ${on([...all].sort((a, b) => away(a) - away(b))[0]!)}.`
        : first === last
          ? `${on(last)}.`
          : `${on(first)}, y ${on(last)}: ${change(first, last)}.`,
  );
  const lines = (inside.length ? inside : all).slice(0, 10).map(({ day, value }) => ({ name: capital(sayDay(day, today)), value: say(que, value, false) }));
  return { result: { resumen: done, dias: lines.map((line) => `${line.name}: ${line.value}`) }, cards: [{ kind: 'lines', title: name, lines, place: 'peso' }], done };
}

async function moods(cuando: string | undefined, ctx: Context): Promise<ToolOutcome> {
  const today = dayOf(ctx.now, ctx.timeZone);
  const span = spanOf(cuando, ctx) ?? { from: startOfDay(addDays(today, -6), ctx.timeZone), to: startOfDay(addDays(today, 1), ctx.timeZone) };
  const during = cuando ? '' : ' en la última semana';
  const days = (await ctx.store.journal.search({ kind: 'mood', from: span.from, to: span.to, limit: 400 })).map(({ data }) => data).filter(({ date, score }) => date && score);
  if (!days.length) return { result: { nada: 'ánimo' }, done: `No has apuntado cómo estabas${during || ' esos días'}.` };
  const each = Object.values(FACES).map(([score, label]) => [days.filter((day) => day.score === score).length, label.toLowerCase()] as const).filter(([count]) => count);
  const done = days.length === 1 ? `${capital(sayDay(days[0]!.date, today))}: ${sayMood(days[0]!)}.` : `${days.length} días apuntados${during}: ${listed(each.map(([count, label]) => `${count} ${label}`))}.`;
  const lines = days.slice(0, 14).map((day) => ({ name: capital(sayDay(day.date, today)), note: sayMood(day) }));
  return { result: { resumen: done, dias: lines.map((line) => `${line.name}: ${line.note}`) }, cards: [{ kind: 'lines', title: 'Cómo has estado', lines, place: 'animo' }], done };
}


// ---------------------------------------------------------------- phase 4: allergens, water, preferences, proposals

async function allergen(args: Args, ctx: Context): Promise<ToolOutcome> {
  const watched = readCuerpo(ctx.docs).allergens ?? [];
  if (!args.alergeno?.trim()) {
    const done = watched.length ? `Vigilo ${listed(watched.map(({ name, by }) => `${name.toLowerCase()}${by ? ` (te lo dijo ${by})` : ''}`))} en tu dieta, tus recetas, lo que comes y las cartas.` : 'No me has pedido vigilar ningún alérgeno. Dime cuál y lo miro en tu dieta, tus recetas, lo que comes y las cartas.';
    return { result: { vigilados: watched.map(({ name, by, at }) => ({ que: name, autor: by, desde: at })) }, done };
  }
  if (args.quitar) {
    const there = watched.find(({ name }) => fold(name) === fold(args.alergeno!));
    if (!there) throw new ToolError(`«${args.alergeno}» no está entre los vigilados.`);
    await unwatchAllergen(ctx, there.id);
    return { result: { quitado: there.name }, done: `Dejo de vigilar ${there.name.toLowerCase()}.` };
  }
  const all = await watchAllergen(ctx, args.alergeno, args.autor);
  const done = `Vigilo ${args.alergeno.toLowerCase()} desde ahora en tu dieta, tus recetas, lo que comes y las cartas, y te aviso si aparece. Cambiar tu plan por una alergia lo decide tu médico o tu nutricionista, no yo.`;
  return { result: { vigilados: all.map(({ name }) => name) }, done };
}

async function water(args: Args, ctx: Context): Promise<ToolOutcome> {
  const day = dayOf(ctx.now, ctx.timeZone);
  const doc = readCuerpo(ctx.docs);
  const before = doc.water?.find((one) => one.day === day)?.ml ?? 0;
  const goal = doc.prefs?.waterMl ?? 2000;
  if (args.agua_ml === undefined) return { result: { hoy_ml: before, objetivo_ml: goal }, done: `Hoy llevas ${before} ml de agua, de unos ${goal} ml.` };
  const ml = Math.max(0, Math.min(10_000, before + Math.round(args.agua_ml)));
  await setWater(ctx, day, ml);
  return { result: { hoy_ml: ml, objetivo_ml: goal }, done: `Agua: ${ml} ml hoy, de unos ${goal} ml.` };
}

async function preferences(args: Args, ctx: Context): Promise<ToolOutcome> {
  const limit = healthLimit(ctx.said);
  if (limit && args.objetivo) return { result: { limite_salud: limit }, done: limit };
  await setPrefs(ctx, {
    ...(args.objetivo ? { goal: args.objetivo } : {}),
    ...(args.cucharada_g ? { spoonG: args.cucharada_g } : {}),
    ...(args.vaso_ml ? { glassMl: args.vaso_ml } : {}),
    ...(args.punado_g ? { handfulG: args.punado_g } : {}),
    ...(args.descanso_segundos ? { restSeconds: args.descanso_segundos } : {}),
  });
  const prefs = readCuerpo(ctx.docs).prefs ?? {};
  const done = `Guardado: objetivo de ${prefs.goal ?? 'mantener'}, cucharada de ${prefs.spoonG ?? 15} g, vaso de ${prefs.glassMl ?? 200} ml, puñado de ${prefs.handfulG ?? 30} g y descanso de ${prefs.restSeconds ?? 90} segundos.`;
  return { result: { preferencias: prefs }, done };
}

function proposals(ctx: Context): ToolOutcome {
  const pending = (readCuerpo(ctx.docs).proposals ?? []).filter(({ status }) => status === 'pendiente');
  if (!pending.length) return { result: { propuestas: [] }, done: 'No hay propuestas esperando tu sí. Tu plan sigue como está.' };
  return {
    result: { propuestas: pending.map(({ who, text, detail }) => ({ quien: who, que: text, por_que: detail })) },
    cards: [{ kind: 'lines', title: 'Propuestas esperando tu sí', lines: pending.map(({ who, text }) => ({ name: who, note: text })) }],
    done: `Esperando tu sí: ${listed(pending.map(({ text }) => text.charAt(0).toLowerCase() + text.slice(1).replace(/\.$/, '')))}. Nada de eso está aplicado.`,
  };
}

const SPOKEN =
  /alergen|vigila|\bagua\b|propuestas? (?:de la nutricionista|del coach|del equipo)|cucharadas?|puñados?|objetivo de (perder|ganar|mantener)|\bpes(?:o|aba|e|ado|arme)\b|bascula|(?:baj|sub|perd|gan)\w* .{0,15}\bkilos?\b|\bkilos? (?:he|llevo|me|de mas)\b|engord|adelgaz|cintura|cadera|\bmuslos?\b|\bmi (?:pecho|brazo)|(?:pecho|brazo) \d|\bmis medidas|\bmedirme|grasa corporal|mi grasa|masa muscular|\banimo|\bhe dormido|\bdormi\b|\bme (?:siento|encuentro|he sentido|he levantado)|como (?:he estado|estaba|estuve)|\bpasos\b|entrenos|\b(?:estoy|estaba|he estado) (?:hoy |muy |super |mas |un poco |algo |bastante |tan |re)?(?:bien|mal|fatal|genial|cansad|agotad|reventad|hech[oa] polvo|trist|content|feliz|nervios|agobiad|estresad|enfadad|enferm|mejor|peor|tranquil|depre|animad)/;
/** He is not only giving a figure. Then she answers him, and the rules say how: without figures. */
const SUFFERING = /atracon|\bvomit|\basco\b|\bgord|\bodio\b|\bculpa|sin comer|no (?:he|quiero|voy a|puedo) com|dej\w+ de comer|\bcastig/;

/** What his iPhone has told of the last week. */
function walked(ctx: Context): ToolOutcome {
  const since = addDays(dayOf(ctx.now, ctx.timeZone), -7);
  const days = readSpots(ctx).health.filter(({ day }) => day > since);
  if (!days.length) return { result: { pasos: [] }, done: 'No me han llegado pasos. Se configuran en Ajustes, en «Tus sitios y tu equilibrio».' };
  const last = days.at(-1)!;
  const today = last.day === dayOf(ctx.now, ctx.timeZone);
  return {
    result: { dias: days },
    ...(last.steps === undefined ? {} : { done: `${today ? 'Hoy' : capital(sayDay(last.day, dayOf(ctx.now, ctx.timeZone)))}: ${figureOf(last.steps)} pasos.` }),
  };
}

export const cuerpoTools: HelenTool[] = [
  {
    name: 'cuerpo',
    description: 'Su peso, sus medidas y cómo está de ánimo; los alérgenos que vigila en dieta, recetas, comidas y cartas; el agua del día; sus medidas caseras y su objetivo; y las propuestas de la nutricionista y el coach esperando su sí. Solo las cifras que diga él, y sin opinar sobre ellas.',
    status: 'Con tu diario',
    when: (ctx) => mentions(ctx, SPOKEN),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['apuntar', 'ver', 'alergeno', 'agua', 'preferencias', 'propuestas'] },
        alergeno: { type: 'string', maxLength: 60, description: 'El que hay que vigilar, o dejar de vigilar con quitar' },
        quitar: { type: 'boolean' },
        autor: { type: 'string', maxLength: 60, description: 'Quién lo dijo, si fue una persona real' },
        agua_ml: { type: 'integer', minimum: -5000, maximum: 5000, description: 'Lo que ha bebido ahora, para sumarlo a hoy' },
        objetivo: { type: 'string', enum: ['mantener', 'perder', 'ganar'] },
        cucharada_g: { type: 'number', minimum: 1, maximum: 100 },
        vaso_ml: { type: 'number', minimum: 50, maximum: 1000 },
        punado_g: { type: 'number', minimum: 5, maximum: 200 },
        descanso_segundos: { type: 'integer', minimum: 15, maximum: 600 },
        ...Object.fromEntries(KEYS.map((key) => [key, { type: 'number', minimum: MEASURES[key][3], maximum: MEASURES[key][4], description: `${MEASURES[key][2]}${key === 'peso' ? '. «74 con 3» es 74.3' : ''}` }])),
        animo: { type: 'string', enum: Object.keys(FACES), description: 'Al apuntar cómo está: lo que más se parezca a lo que cuenta' },
        motivos: { type: 'array', maxItems: 8, items: { type: 'string', enum: REASONS }, description: 'Por qué está así, si lo dice. Los estudios son trabajo' },
        nota: { type: 'string', maxLength: 500, description: 'Lo que cuenta, con sus palabras: «he dormido poco»' },
        cuando: { type: 'string', maxLength: 80, description: 'Sus palabras: al apuntar, el día si no es hoy; al ver, el periodo' },
        que: { type: 'string', enum: [...KEYS, 'medidas', 'animo', 'pasos'], description: 'Al ver: qué quiere saber' },
      },
      required: ['hacer'],
    },
    async run(args: Args, context) {
      const ctx = own(context);
      const outcome = await (args.hacer === 'apuntar' ? note(args, ctx)
        : args.hacer === 'alergeno' ? allergen(args, ctx)
        : args.hacer === 'agua' ? water(args, ctx)
        : args.hacer === 'preferencias' ? preferences(args, ctx)
        : args.hacer === 'propuestas' ? Promise.resolve(proposals(ctx))
        : args.que === 'animo' ? moods(args.cuando, ctx)
        : args.que === 'pasos' ? Promise.resolve(walked(ctx))
        : figures(args.que ?? 'peso', args.cuando, ctx));
      return SUFFERING.test(fold(ctx.said)) ? { result: outcome.result } : outcome;
    },
  },
];
