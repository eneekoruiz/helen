/** The round of his repositories: what is wrong, and which of his AI agents should fix it. */
import type { AgentName, PcState, RepoState } from '../../lib/contract.ts';
import { own, type Context } from '../context.ts';
import { AGENTS, chooseAgent } from '../devices.ts';
import { readSettings } from '../settings.ts';
import { dayOf, sayWhen } from '../time.ts';
import { ToolError, type HelenTool } from '../tool.ts';

interface Found extends RepoState {
  /** A computer that has it cloned. */
  device?: string;
}

/** Each repository once, however many computers see it. */
function reposOf(devices: PcState[]): Found[] {
  const out = new Map<string, Found>();
  // The most recent report wins; any computer that has the folder lends it.
  for (const device of [...devices].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))) {
    for (const repo of device.repos) {
      const known = out.get(repo.url);
      const here = repo.project ? { project: repo.project, device: device.id } : {};
      if (!known) out.set(repo.url, { ...repo, project: undefined, ...here });
      else if (!known.project) Object.assign(known, here);
    }
  }
  return [...out.values()];
}

const troubled = (repo: RepoState) => repo.ci === 'failing' || (repo.alerts ?? 0) > 0 || repo.prs > 0;

interface Work {
  repo: string;
  proyecto: string;
  equipo: string;
  encargo: string;
}
const MARK = 'Mantenimiento del repositorio';

function goal(repo: Found, today: string, ctx: Context): string {
  const problems = [
    repo.ci === 'failing' ? `la integración continua falla${repo.since ? ` desde ${sayWhen(repo.since, true, ctx.now, ctx.timeZone)}` : ''}` : '',
    repo.alerts ? `${repo.alerts} alertas de seguridad` : '',
    repo.prs ? `${repo.prs} PR abiertas que revisar` : '',
  ].filter(Boolean);
  return `${MARK} ${repo.name} (${repo.url}): ${problems.join(', ')}. Arréglalo en una rama nueva helen/mantenimiento-${today}. Pasa las comprobaciones en local antes de dar nada por bueno. No fusiones, no publiques y no hagas push; deja los commits y un resumen.`;
}

async function send(ctx: Context, agent: AgentName, runAt: string, work: Work[]) {
  for (const { proyecto, equipo, encargo } of work) await ctx.pc.enqueue({ kind: 'queue', agent, goal: encargo, project: proyecto, runAt }, { device: equipo, tell: true });
  return {
    result: { encargados_a: AGENTS[agent], repos: work.map((w) => w.repo), estado: runAt === 'quota' ? 'empiezan cuando vuelva la cuota' : 'en la cola de tus ordenadores' },
  };
}

export const reposTools: HelenTool[] = [
  {
    name: 'revisar_repos',
    description: 'La ronda de sus repositorios: integración continua en rojo y desde cuándo, PR abiertas y alertas, y propone encargar los arreglos.',
    status: 'Revisando tus repositorios',
    when: (ctx) => ctx.pc.state().some((device) => device.repos.length > 0),
    parameters: { type: 'object', properties: { arreglar: { type: 'boolean', description: 'Ha pedido que se arreglen' } } },
    async run({ arreglar }: { arreglar?: boolean }, context) {
      const ctx = own(context);
      const devices = ctx.pc.state();
      const bad = reposOf(devices)
        .filter(troubled)
        .sort((a, b) => Number(b.ci === 'failing') - Number(a.ci === 'failing') || (b.alerts ?? 0) - (a.alerts ?? 0) || (a.since ?? '9').localeCompare(b.since ?? '9'));
      const report = bad.slice(0, 15).map((repo) => ({
        repo: repo.name,
        ...(repo.ci === 'failing' ? { ci_en_rojo_desde: repo.since ? sayWhen(repo.since, true, ctx.now, ctx.timeZone) : 'hace poco' } : {}),
        ...(repo.prs ? { pr_abiertas: repo.prs } : {}),
        ...(repo.alerts ? { alertas: repo.alerts } : {}),
      }));
      if (!bad.length) return { result: { todo_bien: true } };

      const { policy } = readSettings(ctx.docs, ctx.now, ctx.timeZone);
      // Nobody is talking in the weekly round: with "no" it only reports.
      const unasked = ctx.channel === 'cron';
      const busy = devices.flatMap((device) => device.tasks).filter((task) => !['done', 'failed'].includes(task.status) && task.goal.startsWith(MARK));
      const fixable = bad.filter((repo) => repo.project && !busy.some((task) => task.goal.startsWith(`${MARK} ${repo.name} `)));
      const elsewhere = bad.filter((repo) => !repo.project).map((repo) => repo.name);
      const result = { repos: report, ...(elsewhere.length ? { sin_clonar_en_ningun_ordenador: elsewhere } : {}) };
      if (ctx.demo || !fixable.length || (unasked && policy.repos === 'no')) return { result };

      const today = dayOf(ctx.now, ctx.timeZone);
      const work: Work[] = fixable.slice(0, 5).map((repo) => ({ repo: repo.name, proyecto: repo.project!, equipo: repo.device!, encargo: goal(repo, today, ctx) }));
      const choice = chooseAgent('mantenimiento', devices, ctx.now, policy, ctx.timeZone);
      // Short of quota it is not started now: it waits for the quota to come back.
      const runAt = choice.runAt ?? ctx.now.toISOString();
      const why = `${AGENTS[choice.agent]}: ${choice.why}.`;
      // "solo" was switched on with a yes of its own.
      if (policy.repos === 'solo' && (arreglar || unasked)) {
        const sent = await send(ctx, choice.agent, runAt, work);
        return { result: { ...result, ...sent.result, por_que: why } };
      }
      return {
        result: { ...result, falta_su_si: `encargar los arreglos a ${AGENTS[choice.agent]}`, por_que: why },
        ask: {
          question: `¿Le encargo ${work.length === 1 ? `el arreglo de ${work[0]!.repo}` : `los ${work.length} arreglos`} a ${AGENTS[choice.agent]}?`,
          detail: `${work.map((w) => w.repo).join(', ')}. Cada uno en su rama, sin fusionar ni publicar. ${why}`,
          confirm: 'Sí, encárgalos',
          cancel: 'Ahora no',
          run: { tool: 'revisar_repos_ok', args: { agente: choice.agent, cuando: runAt, trabajos: work } },
        },
      };
    },
  },
  {
    name: 'revisar_repos_ok',
    description: 'Manda los arreglos que él ha confirmado.',
    approvedOnly: true,
    parameters: {
      type: 'object',
      properties: {
        agente: { type: 'string', enum: Object.keys(AGENTS) },
        cuando: { type: 'string' },
        trabajos: { type: 'array', maxItems: 5, items: { type: 'object', properties: { repo: { type: 'string' }, proyecto: { type: 'string' }, equipo: { type: 'string' }, encargo: { type: 'string' } }, required: ['repo', 'proyecto', 'equipo', 'encargo'] } },
      },
      required: ['agente', 'cuando', 'trabajos'],
    },
    async run({ agente, cuando, trabajos }: { agente: AgentName; cuando: string; trabajos: Work[] }, context) {
      const ctx = own(context);
      const known = new Set(ctx.pc.state().map((device) => device.id));
      if (!trabajos.every((work) => known.has(work.equipo))) throw new ToolError('Uno de esos ordenadores ya no está. Vuelve a revisar los repositorios.');
      return send(ctx, agente, cuando, trabajos);
    },
  },
];
