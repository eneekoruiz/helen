/** His computers as the cloud knows them: their last report and the work that waits for one of them. */
import type { AgentTask, PcAction, PcState } from '../lib/contract.ts';
import { newId } from './crypto.ts';
import { runsThere } from './devices.ts';
import { NO_PC, type PcDoc, type StoredJob } from './docs.ts';
import type { Store } from './recordatorios.ts';
import { known } from './sessions.ts';
import { likeness } from './tasks.ts';
import { MINUTE } from './time.ts';
import { ToolError, type Docs, type NewPcJob, type Pc } from './tool.ts';

/** Without news for this long, a computer is off. */
export const SILENCE = 3 * MINUTE;

export class StorePc implements Pc {
  private readonly docs: Docs;
  private readonly now: Date;
  private readonly store: Pick<Store, 'heard'>;
  constructor(docs: Docs, now: Date, store: Pick<Store, 'heard'> = {}) {
    this.docs = docs;
    this.now = now;
    this.store = store;
  }

  state({ devices, jobs, sessions: notes }: Pick<PcDoc, 'devices' | 'jobs' | 'sessions'> = this.docs.read('pc', NO_PC)): PcState[] {
    const latest = ([id, stored]: [string, PcDoc['devices'][string]]) => {
      const live = this.store.heard?.[id];
      return { id, ...stored, ...(live && live.at > stored.at ? live : {}) };
    };
    const states = Object.entries(devices).map(latest).map(({ id, report, at, name, always }): PcState => ({
      id,
      name: name ?? report.device.name,
      kind: report.device.kind,
      ...((always ?? report.device.always) ? { always: true } : {}),
      at,
      online: this.now.getTime() - Date.parse(at) < SILENCE,
      ...(report.load ? { load: report.load } : {}),
      repos: report.repos ?? [],
      tasks: (report.tasks ?? []).map((task) => ({ ...task, device: id })),
      sessions: known(report.sessions, notes, { online: this.now.getTime() - Date.parse(at) < SILENCE, now: this.now }),
      quotas: report.quotas ?? [],
      projects: report.projects ?? [],
      can: report.can ?? [],
      ...(report.asks === undefined ? {} : { asks: report.asks }),
      ...(report.power ? { power: report.power } : {}),
    }));
    states.sort((a, b) => Number(b.online) - Number(a.online) || Number(b.always ?? 0) - Number(a.always ?? 0) || (b.at ?? '').localeCompare(a.at ?? ''));
    // What nobody has picked up yet is shown too, on the one it is for or on the first.
    for (const job of jobs) {
      const where = states.find((state) => state.id === job.device) ?? states[0];
      if (job.kind === 'queue' && where && !where.tasks.some((task) => task.id === job.id)) where.tasks.push(asked(job, where.online));
    }
    return states;
  }

  async enqueue(job: NewPcJob, { device, tell }: { device?: string; tell?: boolean } = {}): Promise<string> {
    const id = newId();
    await this.docs.update('pc', NO_PC, (doc) => {
      if (doc.jobs.length >= 50) throw new ToolError('Hay demasiados encargos esperando a un ordenador. Cancela alguno antes.');
      const stored = { ...job, id, createdAt: this.now.toISOString(), ...(device ? { device, fixed: true } : {}), ...(tell ? { tell } : {}) } as StoredJob;
      return { ...doc, jobs: [...doc.jobs, stored] };
    });
    return id;
  }

  /** The computer he calls by its name. */
  named(words: string): PcState {
    const states = this.state();
    const [best] = states.map((state) => ({ state, score: state.id === words ? 3 : likeness(state.name, words) })).sort((a, b) => b.score - a.score);
    if (!best || best.score < 0.6) throw new ToolError(states.length ? `¿Qué ordenador? Tiene: ${states.map(({ name }) => name).join(', ')}.` : 'Todavía no hay ningún ordenador conectado.');
    return best.state;
  }

  one(id: string): PcState {
    const found = this.state().find((state) => state.id === id);
    if (!found) throw new ToolError('Ese ordenador no está en la lista.');
    return found;
  }

  /** One of the things a computer lets her do with it. Another one of the same network turns it on. */
  async control(id: string, action: PcAction, arg?: string): Promise<void> {
    const states = this.state();
    const target = this.one(id);
    const by = action === 'wake' ? states.find((state) => state.online && state.id !== id && state.can.includes('wake')) : target;
    if (action === 'wake' && target.online) throw new ToolError(`${target.name} ya está encendido.`);
    if (!by?.online) throw new ToolError(action === 'wake' ? `Para encender ${target.name} hace falta otro ordenador encendido en la misma red.` : `${target.name} está apagado o sin conexión.`);
    if (!by.can.includes(action)) throw new ToolError(`${by.name} no me deja hacer eso. Se permite en la configuración de Helen en ese ordenador.`);
    const lan = this.docs.read('pc', NO_PC).devices[id]?.report.lan;
    if (action === 'wake' && !lan) throw new ToolError(`No sé la dirección de red de ${target.name}: tiene que haberse conectado alguna vez con el programa al día.`);
    await this.enqueue({ kind: 'do', action, ...(action === 'wake' ? { arg: `${lan!.mac} ${lan!.broadcast}` } : arg ? { arg } : {}) }, { device: by.id });
  }

  /** Takes back a job nobody has started, or asks the computer that is doing it to stop. */
  async cancel(id: string): Promise<'gone' | 'asked'> {
    const { jobs } = this.docs.read('pc', NO_PC);
    const job = jobs.find((one) => one.id === id);
    if (job && runsThere(job)) {
      if (!jobs.some((one) => one.kind === 'cancel' && one.taskId === id)) await this.enqueue({ kind: 'cancel', taskId: id }, { device: job.device });
      return 'asked';
    }
    if (job) {
      await this.docs.update('pc', NO_PC, (doc) => ({ ...doc, jobs: doc.jobs.filter((one) => one.id !== id) }));
      return 'gone';
    }
    const where = this.state().find((state) => state.tasks.some((task) => task.id === id));
    if (!where) throw new ToolError('Ese encargo ya no está en ningún ordenador.');
    await this.enqueue({ kind: 'cancel', taskId: id }, { device: where.id });
    return 'asked';
  }

  /** Name and whether he leaves it on, as he sets them here. Null forgets the computer. */
  async set(id: string, change: { name?: string; always?: boolean } | null): Promise<void> {
    await this.docs.update('pc', NO_PC, (doc) => {
      if (!doc.devices[id]) throw new ToolError('Ese ordenador no está en la lista.');
      const { [id]: device, ...others } = doc.devices;
      if (change) return { ...doc, devices: { ...others, [id]: { ...device!, ...change } } };
      return { ...doc, devices: others, jobs: doc.jobs.filter((job) => job.device !== id), left: [...(doc.left ?? []), id].slice(-20) };
    });
  }
}

const asked = (job: Extract<StoredJob, { kind: 'queue' }>, online: boolean): AgentTask => {
  const there = runsThere(job);
  const reason = there ? (online ? undefined : 'Sin conexión con ese ordenador: dirá cómo ha ido cuando vuelva') : job.runAt === 'quota' ? 'Empezará cuando vuelva la cuota' : 'Esperando a que un ordenador lo recoja';
  return {
    id: job.id,
    agent: job.agent,
    goal: job.goal,
    project: job.project ?? '',
    status: there ? 'running' : 'requested',
    runAt: job.runAt === 'quota' ? null : job.runAt,
    ...(reason ? { reason } : {}),
    ...(job.device ? { device: job.device } : {}),
  };
};
