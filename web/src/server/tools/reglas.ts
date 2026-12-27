/** The washing machine, the hours of his gym and how he wants the notices that depend on where he is. */
import { lasting, ruleOf, RULES, STRETCH, type PlaceHours, type Who } from '../../lib/reglas.ts';
import { own, type Context } from '../context.ts';
import { mentions } from '../extras/shared.ts';
import { dropHours, endLaundry, findHours, opensOn, readReglas, reglasView, savePlaceHours, setRule, startLaundry } from '../reglas.ts';
import { presence } from '../spots.ts';
import { clock, dayOf } from '../time.ts';
import { ToolError, type HelenTool, type ToolOutcome } from '../tool.ts';
import { understandWhen } from '../when.ts';

const DAYS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'] as const;
const text = (maxLength: number, description?: string) => ({ type: 'string', maxLength, ...(description ? { description } : {}) });
const HOURS = { type: 'array', maxItems: 4, items: { type: 'string', pattern: STRETCH.source }, description: 'Tramos como "06:30-22:00". Vacío, cerrado' };

interface Laundry {
  hacer: 'puesta' | 'tendida' | 'ver';
  minutos?: number;
}
interface Hours {
  hacer: 'abre' | 'ver' | 'guardar' | 'quitar';
  sitio?: string;
  cuando?: string;
  normal?: Partial<Record<(typeof DAYS)[number], string[]>>;
  especiales?: Array<{ dia: string; horas: string[]; motivo?: string }>;
  webs?: string[];
}
interface Notices {
  hacer: 'ver' | 'cambiar';
  cual?: string;
  encendido?: boolean;
  quien?: Who;
  numeros?: Record<string, number>;
}

function laundryNow(ctx: Context): string {
  const { laundry } = readReglas(ctx.docs);
  if (!laundry) return 'No hay ninguna lavadora puesta.';
  const ago = ctx.now.getTime() - Date.parse(laundry.endsAt);
  return laundry.late ? `Acabó hace ${lasting(ago)}: hay que volver a ponerla.` : ago < 0 ? `Acaba a las ${clock(new Date(laundry.endsAt), ctx.timeZone)}.` : `Acabó hace ${lasting(ago)} y está sin tender.`;
}

export const reglasTools: HelenTool[] = [
  {
    name: 'lavadora',
    description: 'La lavadora. puesta: la acaba de poner, con lo que tarda si lo dice. tendida: ya la ha tendido o la ha sacado. ver: cuánto le queda o cuánto lleva dentro. Los avisos salen solos según esté en casa o fuera.',
    status: 'Con la lavadora',
    when: (ctx) => mentions(ctx, /lavadora|colada|\btend(?:er|ido|ida|erla|ere)\b/) || Boolean(readReglas(ctx.docs).laundry),
    parameters: { type: 'object', properties: { hacer: { type: 'string', enum: ['puesta', 'tendida', 'ver'] }, minutos: { type: 'integer', minimum: 5, maximum: 360, description: 'Lo que tarda, solo si lo dice' } }, required: ['hacer'] },
    async run({ hacer, minutos }: Laundry, context): Promise<ToolOutcome> {
      const ctx = own(context);
      if (hacer === 'ver') return { result: { lavadora: laundryNow(ctx) }, done: laundryNow(ctx) };
      if (hacer === 'tendida') return (await endLaundry(ctx)) ? { result: { ok: true }, done: 'Hecho, no te digo nada más de la lavadora.' } : { result: { ok: true }, done: 'No tenía ninguna apuntada. Una menos.' };
      const { endsAt } = await startLaundry(ctx, minutos);
      const away = presence(ctx).where === 'desconocida' ? ' No sé si estás en casa o fuera, así que te aviso cuando acabe.' : '';
      return { result: { acaba: endsAt }, done: `Acaba a las ${clock(new Date(endsAt), ctx.timeZone)}. Te aviso.${away}` };
    },
  },
  {
    name: 'horario',
    description: 'A qué hora abre un sitio suyo, como su gimnasio, mirando su web oficial. abre: si abre un día («¿mañana abre?»). guardar: su horario normal, días especiales y la web donde lo ponen. ver: lo que hay guardado. quitar: deja de mirarlo. Nunca lo digas de memoria.',
    status: 'Mirando su horario',
    when: (ctx) => mentions(ctx, /\babre|\bcierra|abiert|cerrad|horario|festivo/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['abre', 'ver', 'guardar', 'quitar'] },
        sitio: text(80, 'Como lo llama'),
        cuando: text(60, 'Con abre: sus palabras, «mañana», «el 1 de enero»'),
        normal: { type: 'object', properties: Object.fromEntries(DAYS.map((day) => [day, HOURS])), description: 'Con guardar: solo los días que diga' },
        especiales: { type: 'array', maxItems: 60, items: { type: 'object', properties: { dia: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, horas: HOURS, motivo: text(100) }, required: ['dia', 'horas'] } },
        webs: { type: 'array', maxItems: 5, items: text(500), description: 'Páginas https suyas, o el PDF del calendario' },
      },
      required: ['hacer'],
    },
    async run({ hacer, sitio, cuando, normal, especiales, webs }: Hours, context): Promise<ToolOutcome> {
      const ctx = own(context);
      const doc = readReglas(ctx.docs);
      if (hacer === 'abre') {
        const when = cuando ? understandWhen(cuando, { now: ctx.now, timeZone: ctx.timeZone }) : { at: ctx.now };
        if (!when) throw new ToolError(`No entiendo qué día es «${cuando}».`);
        const { place, said } = await opensOn(ctx, sitio, dayOf(when.at, ctx.timeZone));
        return { result: { sitio: place.name, respuesta: said }, done: said };
      }
      if (hacer === 'ver') return { result: { sitios: (doc.hours ?? []).map(({ name, week, special, sources, checkedAt, problem }) => ({ nombre: name, normal: Object.fromEntries(DAYS.map((day, i) => [day, week[i]])), especiales: special.filter(({ day }) => day >= dayOf(ctx.now, ctx.timeZone)).slice(0, 20), webs: sources, mirado: checkedAt, ...(problem ? { problema: problem } : {}) })) } };
      if (hacer === 'quitar') {
        const place = findHours(doc, sitio);
        if (!place) throw new ToolError('Ese sitio no lo tengo.');
        await dropHours(ctx, place.id);
        return { result: { ok: true }, done: `Ya no miro el horario de ${place.name}.` };
      }
      if (!sitio) throw new ToolError('¿De qué sitio?');
      const old = findHours(doc, sitio, true);
      if (!old && !normal && !webs?.length) throw new ToolError('Dime al menos su horario normal o la web donde lo ponen.');
      const place: PlaceHours = await savePlaceHours(ctx, {
        name: sitio,
        ...(normal ? { week: DAYS.map((day, i) => normal[day] ?? old?.week[i] ?? []) } : {}),
        ...(especiales ? { special: especiales.map(({ dia, horas, motivo }) => ({ day: dia, hours: horas, ...(motivo ? { why: motivo } : {}) })) } : {}),
        ...(webs ? { sources: webs } : {}),
      });
      return { result: { guardado: place.name }, done: `Guardado el horario de ${place.name}.${place.sources.length ? ' Lo miro en su web cada semana.' : ' Sin su web no puedo comprobar los festivos.'}` };
    },
  },
  {
    name: 'avisos_lugar',
    description: `Cómo quiere los avisos que dependen de dónde está: ${RULES.map(({ id, name }) => `${id} (${name.toLowerCase()})`).join(', ')}. ver: cómo están y quién da cada uno, tú o Muse. cambiar: encenderlos, apagarlos, quién los da o cada cuánto («que insista cada hora»).`,
    status: 'Con tus avisos',
    when: (ctx) => mentions(ctx, /avis|insist|lavadora|sedentari|levant(?:arme|ate)|quieto|paseo/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['ver', 'cambiar'] },
        cual: { type: 'string', enum: RULES.map(({ id }) => id) },
        encendido: { type: 'boolean' },
        quien: { type: 'string', enum: ['helen', 'muse'] },
        numeros: { type: 'object', properties: Object.fromEntries(RULES.flatMap(({ params }) => params.map(({ id, name, unit, min, max }) => [id, { type: 'integer', minimum: min, maximum: max, description: `${name}, en ${unit === 'h' ? 'horas' : 'minutos'}` }]))) },
      },
      required: ['hacer'],
    },
    async run({ hacer, cual, encendido, quien, numeros }: Notices, context): Promise<ToolOutcome> {
      const ctx = own(context);
      if (hacer === 'ver') return { result: { avisos: reglasView(ctx).rules.map(({ id, name, on, by, params }) => ({ id, nombre: name, encendido: on, lo_da: by, numeros: Object.fromEntries(params.map((param) => [param.id, `${param.value} ${param.unit}`])) })) } };
      if (!cual || !ruleOf(cual)) throw new ToolError(`¿Cuál? Hay: ${RULES.map(({ name }) => name.toLowerCase()).join(', ')}.`);
      const change = await setRule(ctx, cual, { on: encendido, by: quien, params: numeros });
      return { result: { ok: true }, done: `${change.what} Se lo dejo dicho a Muse para que haga lo mismo.` };
    },
  },
];
