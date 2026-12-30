/** Every tool Helen has. The chat, the channels and the live voice only use what this file exports. */
import { z } from 'zod';
import { CONNECTIONS, type ConnectionId } from '../../lib/conexiones.ts';
import { own } from '../context.ts';
import { extraTools } from '../extras/index.ts';
import { cardOf, mayAsk, mayWrite, onlyLooks, type ToolCard } from '../agentTools.ts';
import { crashed, worked } from '../failures.ts';
import { gestionesTools } from '../gestiones/index.ts';
import { GoogleError } from '../google/auth.ts';
import { ApiError } from '../http.ts';
import { secretCard, secretInside } from '../secrets.ts';
import { readPersonas } from '../equipo.ts';
import { featureOf, isOff, readFeatures } from '../switches.ts';
import { away, fell, inTime, nameOf, ownerOf, stood } from '../team.ts';
import { NotConnected, ToolError, type HelenTool, type ToolContext, type ToolOutcome } from '../tool.ts';
import { agentesTools } from './agentes.ts';
import { ajustesTools } from './ajustes.ts';
import { bandejaTools } from './bandeja.ts';
import { bibliotecaTools } from './biblioteca.ts';
import { buscarTools } from './buscar.ts';
import { cabosTools } from './cabos.ts';
import { comidaTools } from './comida.ts';
import { correoTools } from './correo.ts';
import { cuentasTools } from './cuentas.ts';
import { cuadernosTools } from './cuadernos.ts';
import { cuerpoTools } from './cuerpo.ts';
import { dietaTools } from './dieta.ts';
import { driveTools } from './drive.ts';
import { duolingoTools } from './duolingo.ts';
import { entrenoTools } from './entreno.ts';
import { equipoTools } from './equipo.ts';
import { fallosTools } from './fallos.ts';
import { finanzasTools } from './finanzas.ts';
import { gestorTools } from './gestor.ts';
import { gmailTools } from './gmail.ts';
import { iaTools } from './ia.ts';
import { hogarTools } from './hogar.ts';
import { ideasTools } from './ideas.ts';
import { ideasBTools } from './ideasB.ts';
import { ideasCTools } from './ideasC.ts';
import { altavozTools } from './altavoz.ts';
import { awayLine } from '../meantime.ts';
import { levelGate, readPermisos, TOOL_FUNCTION } from '../permisos.ts';
import { kindOf, spendOf, supervise } from '../supervisor.ts';
import { iniciativaTools } from './iniciativa.ts';
import { memoriaTools } from './memoria.ts';
import { museTools } from './muse.ts';
import { notasTools } from './notas.ts';
import { ordenadorTools } from './ordenador.ts';
import { papelTools } from './papel.ts';
import { platoTools } from './plato.ts';
import { profesoraTools } from './profesora.ts';
import { reglasTools } from './reglas.ts';
import { repasoTools } from './repaso.ts';
import { reposTools } from './repos.ts';
import { seguridadTools } from './seguridad.ts';
import { sitiosTools } from './sitios.ts';
import { tareasTools } from './tareas.ts';
import { viajeTools } from './viajes.ts';
import { vidaTools } from './vida.ts';
import { supervisorTools } from './supervisor.ts';

export { systemPrompt } from '../prompt.ts';

/** Register a module here, and each of its tools in `team.ts`. */
const modules: HelenTool[][] = [tareasTools, ajustesTools, comidaTools, dietaTools, platoTools, finanzasTools, cuadernosTools, entrenoTools, cuerpoTools, bibliotecaTools, vidaTools, iaTools, gestionesTools, extraTools, correoTools, bandejaTools, driveTools, buscarTools, reposTools, memoriaTools, repasoTools, gestorTools, papelTools, museTools, seguridadTools, equipoTools, notasTools, profesoraTools, viajeTools, sitiosTools, fallosTools, gmailTools, cuentasTools, cabosTools, iniciativaTools, hogarTools, altavozTools, ideasTools, ideasBTools, ideasCTools, supervisorTools, agentesTools, ordenadorTools, reglasTools, duolingoTools];

const byName = new Map<string, HelenTool>();
const checks = new Map<string, z.ZodType>();
for (const tool of modules.flat()) {
  if (byName.has(tool.name)) throw new Error(`Two tools are called ${tool.name}`);
  byName.set(tool.name, tool);
}

export const findTool = (name: string): HelenTool | undefined => byName.get(name);

/** What an outside agent finds here. What each one may do without asking him is in `agentTools.ts`. */
export const agentTools = (ctx: ToolContext): ToolCard[] => {
  const off = new Set(readFeatures(ctx).filter((feature) => feature.off).map(({ id }) => id));
  return [...byName.values()].filter((tool) => mayAsk(tool) && !off.has(featureOf(tool.name)?.id as never) && !away(ctx, ownerOf(tool.name)) && (tool.when?.({ ...ctx, live: true }) ?? true)).map(cardOf);
};
export const toolNames = (): string[] => [...byName.keys()];

/** What the model is told it can do right now. */
export function toolDeclarations(ctx: ToolContext): Array<{ name: string; description: string; parameters: object }> {
  const off = new Set(readFeatures(ctx).filter((feature) => feature.off).map(({ id }) => id));
  return [...byName.values()]
    .filter((tool) => {
      const feature = featureOf(tool.name);
      return !tool.approvedOnly && !(feature && off.has(feature.id)) && (tool.when?.(ctx) ?? true) && !away(ctx, ownerOf(tool.name)) && (!ctx.agent || mayAsk(tool));
    })
    .map(({ name, description, parameters }) => ({ name, description, parameters }));
}

/** Runs a tool the model asked for. What goes wrong is told to the model as a result; it only throws when his session is over. */
export async function runTool(name: string, args: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  const tool = byName.get(name);
  // Turned off says so plainly, even when the tool would not be offered for these words anyway.
  const off = tool && featureOf(tool.name);
  if (off && isOff(ctx, off.id)) return failed(off.whenOff);
  if (!tool || tool.approvedOnly || !(tool.when?.(ctx.agent ? { ...ctx, live: true } : ctx) ?? true)) {
    await crashed(ctx, { tool: name, args }, new Error(`No existe la herramienta ${name}.`));
    return failed(`No existe la herramienta ${name}.`);
  }
  // Heard in the live voice, or read in a photo or a mail: it is neither written nor looked for anywhere.
  const secret = secretInside(args);
  if (secret) return ctx.agent ? failed('Ahí va una contraseña o una clave. Eso no pasa por aquí: que la ponga Eneko.') : secretCard(secret, ctx);
  // An outside agent only looks, or writes what he can take back if its key says so. The rest waits for Eneko's yes.
  if (ctx.agent && !mayAsk(tool)) return failed('Eso no lo hace ningún agente: solo Eneko.');
  if (ctx.agent && !onlyLooks(tool, args) && !mayWrite(tool, args, ctx.agent)) {
    const detail = inWords(tool.name, args ?? {});
    return { result: { falta_su_si: detail }, ask: { question: '¿Lo hago?', detail, confirm: 'Sí, hazlo', cancel: 'No', run: { tool: tool.name, args: args ?? {} } } };
  }
  const outcome = await execute(tool, args, ctx);
  if (tool.theirs?.(args ?? {})) Object.assign(ctx.others, { read: true, now: true });
  return outcome;
}

/** Runs what Eneko said yes to. Only for the `run` of a proposal whose signature has been checked. */
export async function runApproved(run: { tool: string; args: unknown }, ctx: ToolContext): Promise<ToolOutcome> {
  const tool = byName.get(run.tool);
  return tool ? execute(tool, run.args, ctx, true) : failed('Eso ya no se puede hacer.');
}

const failed = (message: string): ToolOutcome => ({ result: { error: message } });
/** Next to why it cannot be, how to put it right with a tap. */
const missing = (what: ConnectionId, message: string, { channel }: ToolContext): ToolOutcome => ({
  result: { error: message, conectar: `Le sale una tarjeta para conectar ${CONNECTIONS[what]} con un toque: díselo y no le expliques los pasos.` },
  cards: [{ kind: 'connect', what }],
  done: `${message} ${channel === 'web' ? 'Aquí lo conectas con un toque.' : 'Te he dejado el botón en la conversación de Helen.'}`,
});

/** What goes without saying when he only wants to know what it was about. */
const OBVIOUS = new Set(['cosas', 'cuales', 'hacer', 'nombre', 'que', 'texto', 'titulo']);
/** «Borrar tareas. Cuales: uno, dos». What an agent wants to use, so that he knows what he says yes to. `brief`: «Borrar tareas. Uno, dos». */
export function inWords(tool: string, args: unknown, brief = false): string {
  const plain = (value: unknown): string => (Array.isArray(value) ? value.map(plain).join(', ') : value && typeof value === 'object' ? Object.entries(value).map(([key, item]) => `${brief && OBVIOUS.has(key) ? '' : `${key.replaceAll('_', ' ')}: `}${plain(item)}`).join('; ') : String(value));
  const [name, given] = [tool.replaceAll('_', ' '), plain(args)];
  const big = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  return `${big(name)}.${given ? ` ${big(given)}` : ''}`.slice(0, 1500);
}

/** They write down what has already happened to him, so for them it is still the moment he said it. */
const DIARIES = new Set(['finanzas', 'comidas', 'dieta', 'plato', 'cuadernos', 'entreno', 'cuerpo', 'biblioteca']);

/** How many things of his this request has changed so far. */
const touched = (ctx: ToolContext): number => own(ctx).tasks.undo().length + own(ctx).docs.touched;

async function execute(tool: HelenTool, args: unknown, ctx: ToolContext, approved = false): Promise<ToolOutcome> {
  // Turned off by him: it does not run, write or spend anything, even if he said yes to it before turning it off.
  const feature = featureOf(tool.name);
  if (feature && isOff(ctx, feature.id)) return failed(feature.whenOff);
  const who = ownerOf(tool.name);
  // la nutricionista and el coach share Cuerpo but switch off separately (phase 3): off means not run, not written.
  const persona = { comidas: 'nutricionista', dieta: 'nutricionista', dieta_ok: 'nutricionista', recetas: 'nutricionista', plato: 'nutricionista', plato_ok: 'nutricionista', entreno: 'coach', apuntes: 'profesor', profesora: 'profesor' }[tool.name] as
    | 'nutricionista'
    | 'coach'
    | 'profesor'
    | undefined;
  if (persona && readPersonas(ctx).find(({ id }) => id === persona)?.off)
    return failed(`${{ coach: 'El coach está apagado. Puedes encenderlo', profesor: 'La profesora está apagada. Puedes encenderla', nutricionista: 'La nutricionista está apagada. Puedes encenderla' }[persona]} en Control, en Equipo.`);
  const out = away(ctx, who);
  if (out) return failed(`${nameOf(who!)} está ${out}, así que ahora no se puede. Lo demás sigue igual.`);
  let check = checks.get(tool.name);
  if (!check) checks.set(tool.name, (check = z.fromJSONSchema(tool.parameters as never)));
  const parsed = check.safeParse(args ?? {});
  if (!parsed.success)
    return failed(`Argumentos no válidos: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || 'objeto'}: ${i.message}`).join('; ')}`);
  // A secret in the arguments never runs, not even with his yes: it goes to the card he fills in himself.
  const secret = secretInside(parsed.data);
  if (secret) return secretCard(secret, ctx);
  // His permission levels (15) and the gentle stop (71), only where he set them. Looking is never asked.
  const looks = onlyLooks(tool, parsed.data);
  const gate = approved || ctx.demo || tool.readOnly ? null : levelGate(ctx, tool.name, approved);
  if (gate && 'block' in gate) return failed(gate.block);
  let detail: string | null = null;
  try {
    if (!approved && !ctx.demo) detail = tool.asks?.(parsed.data, ctx) ?? (gate && 'ask' in gate && !looks ? gate.ask : null);
  } catch (error) {
    // It cannot be done at all: that is said at once, and there is nothing to ask him.
    if (error instanceof NotConnected) return missing(error.what, error.message, ctx);
    if (error instanceof ToolError) return failed(error.message);
    throw error;
  }
  // The security supervisor (lote 10) reviews every action before it runs, approved ones too:
  // fixed rules first, the AI only for the doubtful. Demo has no data of his, so it is not reviewed.
  if (!ctx.demo) {
    const args = (parsed.data ?? {}) as Record<string, unknown>;
    const kind = kindOf(tool.name, args, looks);
    const functionId = TOOL_FUNCTION[tool.name];
    const permisos = readPermisos(ctx.docs);
    const verdict = await supervise(ctx, {
      tool: tool.name,
      kind,
      // What an agent says is never his words.
      ...(ctx.agent ? { actor: 'agente_externo' as const, actorId: ctx.agent.keyId } : { actor: 'helen' as const, hisWords: ctx.said }),
      args,
      readOnly: tool.readOnly,
      approvedByEneko: approved,
      othersRead: ctx.others.read,
      level: functionId ? permisos.levels?.[functionId] : undefined,
      paused: Boolean(permisos.paused && (functionId || ctx.agent)),
      spendEuros: spendOf(kind, args),
    });
    if (verdict.decision === 'denegar') return failed(verdict.why);
    if (verdict.decision === 'preguntar' && !detail && !approved)
      return {
        result: { falta_su_si: verdict.why },
        ask: { question: '¿Lo hago?', detail: verdict.why, confirm: 'Sí, hazlo', cancel: 'No', run: { tool: tool.name, args: parsed.data } },
      };
  }
  if (detail) return { result: { falta_su_si: detail }, ask: { question: '¿Lo hago?', detail, confirm: 'Sí, hazlo', cancel: 'No', run: { tool: tool.name, args: parsed.data } } };
  try {
    const before = touched(ctx);
    const { tasks } = own(ctx);
    const his = tasks.undo().length;
    tasks.looked = false;
    const outcome = await inTime(tool.run(parsed.data, ctx.saidAt && DIARIES.has(tool.name) ? { ...ctx, now: ctx.saidAt } : ctx));
    if (who && touched(ctx) > before) ctx.crew.add(who);
    await stood(ctx, who);
    await worked(ctx, tool.name);
    const changed = tasks.undo().length > his;
    // What only looks at them, or changes them. What notes something else besides looking has nothing to say of this.
    const note = changed || (tasks.looked && touched(ctx) === before) ? awayLine(own(ctx), changed) : null;
    if (!note) return outcome;
    const result = outcome.result && typeof outcome.result === 'object' && !Array.isArray(outcome.result) ? outcome.result : { resultado: outcome.result };
    return { ...outcome, result: { ...result, recordatorios: note }, ...(outcome.done ? { done: `${outcome.done} ${note}` } : {}) };
  } catch (error) {
    if (error instanceof NotConnected) return missing(error.what, error.message, ctx);
    if (error instanceof ToolError) return failed(error.message);
    // Without a session nothing else is going to work: he has to sign in again.
    if (error instanceof ApiError && error.code === 'signed_out') throw error;
    await fell(ctx, who, error);
    await crashed(ctx, { tool: tool.name, args: parsed.data }, error);
    if (error instanceof GoogleError && error.google === 401) return missing('google', error.message, ctx);
    if (error instanceof ApiError) return failed(error.message);
    console.error(`[helen] ${tool.name}:`, error instanceof Error ? error.message : 'unknown error');
    return failed('Ha fallado y no se ha hecho nada seguro. Díselo y que lo pruebe otra vez.');
  }
}
