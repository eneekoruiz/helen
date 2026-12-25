/** Every tool Helen has. The chat, the channels and the live voice only use what this file exports. */
import { z } from 'zod';
import { own } from '../context.ts';
import { extraTools } from '../extras/index.ts';
import { crashed, worked } from '../failures.ts';
import { gestionesTools } from '../gestiones/index.ts';
import { ApiError } from '../http.ts';
import { secretCard, secretInside } from '../secrets.ts';
import { away, fell, inTime, nameOf, ownerOf, stood } from '../team.ts';
import { ToolError, type HelenTool, type ToolContext, type ToolOutcome } from '../tool.ts';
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
import { entrenoTools } from './entreno.ts';
import { equipoTools } from './equipo.ts';
import { fallosTools } from './fallos.ts';
import { finanzasTools } from './finanzas.ts';
import { gestorTools } from './gestor.ts';
import { gmailTools } from './gmail.ts';
import { iaTools } from './ia.ts';
import { memoriaTools } from './memoria.ts';
import { notasTools } from './notas.ts';
import { papelTools } from './papel.ts';
import { repasoTools } from './repaso.ts';
import { reposTools } from './repos.ts';
import { seguridadTools } from './seguridad.ts';
import { sitiosTools } from './sitios.ts';
import { tareasTools } from './tareas.ts';
import { viajeTools } from './viajes.ts';
import { vidaTools } from './vida.ts';
import { whatsappTools } from './whatsapps.ts';

export { systemPrompt } from '../prompt.ts';

/** Register a module here, and each of its tools in `team.ts`. */
const modules: HelenTool[][] = [tareasTools, comidaTools, dietaTools, finanzasTools, cuadernosTools, entrenoTools, cuerpoTools, bibliotecaTools, vidaTools, iaTools, gestionesTools, extraTools, correoTools, bandejaTools, driveTools, buscarTools, reposTools, memoriaTools, repasoTools, gestorTools, papelTools, whatsappTools, seguridadTools, equipoTools, notasTools, viajeTools, sitiosTools, fallosTools, gmailTools, cuentasTools, cabosTools];

const byName = new Map<string, HelenTool>();
const checks = new Map<string, z.ZodType>();
for (const tool of modules.flat()) {
  if (byName.has(tool.name)) throw new Error(`Two tools are called ${tool.name}`);
  byName.set(tool.name, tool);
}

export const findTool = (name: string): HelenTool | undefined => byName.get(name);

/**
 * What an outside agent may use on /api/agent/v1: tools that only look, minus the ones that hand over secrets.
 * Everything else it asks for becomes a proposal for Eneko, never something it runs itself.
 */
const AGENT_NEVER = new Set(['contrasena']);
export const agentAllowed = (tool: HelenTool): boolean => Boolean(tool.readOnly) && !tool.approvedOnly && !AGENT_NEVER.has(tool.name);
export const agentTools = (ctx: ToolContext): Array<{ name: string; description: string }> =>
  [...byName.values()].filter((tool) => agentAllowed(tool) && (tool.when?.(ctx) ?? true)).map(({ name, description }) => ({ name, description }));
export const toolNames = (): string[] => [...byName.keys()];

/** What the model is told it can do right now. */
export function toolDeclarations(ctx: ToolContext): Array<{ name: string; description: string; parameters: object }> {
  return [...byName.values()]
    .filter((tool) => !tool.approvedOnly && (tool.when?.(ctx) ?? true) && !away(ctx, ownerOf(tool.name)) && (!ctx.agent || agentAllowed(tool)))
    .map(({ name, description, parameters }) => ({ name, description, parameters }));
}

/** Runs a tool the model asked for. What goes wrong is told to the model as a result; it only throws when his session is over. */
export async function runTool(name: string, args: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  const tool = byName.get(name);
  if (!tool || tool.approvedOnly || !(tool.when?.(ctx) ?? true)) {
    await crashed(ctx, { tool: name, args }, new Error(`No existe la herramienta ${name}.`));
    return failed(`No existe la herramienta ${name}.`);
  }
  // Heard in the live voice, or read in a photo or a mail: it is neither written nor looked for anywhere.
  const secret = secretInside(args);
  if (secret) return secretCard(secret, ctx);
  // An outside agent never writes by itself: what it wants done waits for Eneko's yes, like any other proposal.
  if (ctx.agent && !agentAllowed(tool)) {
    const detail = `El agente «${ctx.agent.name}» quiere usar ${tool.name} con ${JSON.stringify(args ?? {}).slice(0, 500)}.`;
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

/** They write down what has already happened to him, so for them it is still the moment he said it. */
const DIARIES = new Set(['finanzas', 'comidas', 'dieta', 'cuadernos', 'entreno', 'cuerpo', 'biblioteca']);

/** How many things of his this request has changed so far. */
const touched = (ctx: ToolContext): number => own(ctx).tasks.undo().length + own(ctx).docs.touched;

async function execute(tool: HelenTool, args: unknown, ctx: ToolContext, approved = false): Promise<ToolOutcome> {
  const who = ownerOf(tool.name);
  const out = away(ctx, who);
  if (out) return failed(`${nameOf(who!)} está ${out}, así que ahora no se puede. Lo demás sigue igual.`);
  let check = checks.get(tool.name);
  if (!check) checks.set(tool.name, (check = z.fromJSONSchema(tool.parameters as never)));
  const parsed = check.safeParse(args ?? {});
  if (!parsed.success)
    return failed(`Argumentos no válidos: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || 'objeto'}: ${i.message}`).join('; ')}`);
  const detail = approved || ctx.demo ? null : (tool.asks?.(parsed.data, ctx) ?? null);
  if (detail) return { result: { falta_su_si: detail }, ask: { question: '¿Lo hago?', detail, confirm: 'Sí, hazlo', cancel: 'No', run: { tool: tool.name, args: parsed.data } } };
  try {
    const before = touched(ctx);
    const outcome = await inTime(tool.run(parsed.data, ctx.saidAt && DIARIES.has(tool.name) ? { ...ctx, now: ctx.saidAt } : ctx));
    if (who && touched(ctx) > before) ctx.crew.add(who);
    await stood(ctx, who);
    await worked(ctx, tool.name);
    return outcome;
  } catch (error) {
    if (error instanceof ToolError) return failed(error.message);
    // Without a session nothing else is going to work: he has to sign in again.
    if (error instanceof ApiError && error.code === 'signed_out') throw error;
    await fell(ctx, who, error);
    await crashed(ctx, { tool: tool.name, args: parsed.data }, error);
    if (error instanceof ApiError) return failed(error.message);
    console.error(`[helen] ${tool.name}:`, error instanceof Error ? error.message : 'unknown error');
    return failed('Ha fallado y no se ha hecho nada seguro. Díselo y que lo pruebe otra vez.');
  }
}
