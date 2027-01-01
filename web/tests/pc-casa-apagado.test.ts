import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hereBody, takeIn } from '../src/server/hereRoute.ts';
import { tickHomePcOff } from '../src/server/pcCasa.ts';
import { ordenadorTools } from '../src/server/tools/ordenador.ts';

/**
 * Eneko, 2027-01-01: al llegar a casa de verdad (geovalla precisa 60 m /
 * histéresis 120 m, la del purificador) el PC de casa se apaga, por ahora,
 * con su consentimiento permanente. Barrio, desconocida o la palabra sola
 * de la señal no apagan nada; al salir no se enciende; encargado no es
 * apagado: se verifica por desconexión.
 */

interface FakePc {
  id: string;
  name: string;
  online: boolean;
  can: string[];
  version?: string;
  power?: { cpuMax: number };
  tasks: Array<{ status: string }>;
  sessions: Array<{ state: string }>;
}

function harness(pcs: FakePc[]) {
  const store = new Map<string, any>();
  const jobs: Array<{ device: string; action: string }> = [];
  const notices: Array<{ id: string; title: string; text: string }> = [];
  const ctx: any = {
    now: new Date('2027-01-01T18:00:00Z'),
    timeZone: 'Europe/Madrid',
    channel: 'siri',
    said: '',
    others: { read: false },
    docs: {
      read: (name: string, empty: object) => store.get(name) ?? empty,
      update: async (name: string, empty: object, change: (doc: any) => any) => {
        const next = change(store.get(name) ?? structuredClone(empty));
        store.set(name, next);
        return next;
      },
    },
    pc: {
      state: () =>
        pcs.map((pc) => ({
          kind: 'sobremesa',
          at: ctx.now.toISOString(),
          repos: [],
          quotas: [],
          projects: [],
          ...pc,
        })),
      control: async (id: string, action: string) => {
        const pc = pcs.find((one) => one.id === id)!;
        if (!pc.online) throw new Error('apagado');
        if (!pc.can.includes(action)) throw new Error('no deja');
        jobs.push({ device: id, action });
        // The real queue: the job waits in the pc doc until the computer answers.
        await ctx.docs.update('pc', { devices: {}, jobs: [] }, (doc: any) => ({
          ...doc,
          jobs: [...doc.jobs, { id: `job-${jobs.length}`, kind: 'do', action, device: id, createdAt: ctx.now.toISOString() }],
        }));
      },
    },
    notify: async (notice: any) => {
      notices.push(notice);
      return true;
    },
  };
  return { ctx, store, jobs, notices, pcs };
}

const homePc = (extra: Partial<FakePc> = {}): FakePc => ({
  id: 'torre',
  name: 'PC de casa',
  online: true,
  can: ['power', 'shutdown'],
  version: '2.1.0',
  tasks: [],
  sessions: [],
  ...extra,
});

async function seedHome(ctx: any) {
  await ctx.docs.update('spots', { spots: [], visits: [], health: [] }, () => ({
    spots: [{ id: 'h', name: 'casa', type: 'casa', radius: 150, lat: 40, lon: -3 }],
    visits: [],
    health: [],
  }));
}
const north = (metres: number, exactitud = 10) => ({ lat: 40 + metres / 111_320, lon: -3, exactitud });
const record = (store: Map<string, any>) => store.get('pc')?.homeOff;

test('llegada precisa a casa: apaga el PC de casa una sola vez por llegada, encargado no verificado', async () => {
  const { ctx, store, jobs } = harness([homePc()]);
  await seedHome(ctx);
  const { di } = await takeIn(ctx, hereBody.parse({ que: 'llego', sitio: 'casa', ...north(20) }));
  assert.deepEqual(jobs, [{ device: 'torre', action: 'shutdown' }]);
  assert.match(di ?? '', /apag/i);
  assert.match(di ?? '', /encargado|se confirma|desconect/i, 'encargado no se dice apagado');
  assert.equal(record(store)?.status, 'encargado');
  // Repeated precise fixes in the same arrival never order it twice.
  await takeIn(ctx, hereBody.parse({ que: 'estoy', ...north(15) }));
  await takeIn(ctx, hereBody.parse({ que: 'llego', sitio: 'casa', ...north(10) }));
  assert.equal(jobs.length, 1);
});

test('barrio, fuera, imprecisa y palabra sola no apagan; salir no enciende', async () => {
  const { ctx, jobs } = harness([homePc()]);
  await seedHome(ctx);
  await takeIn(ctx, hereBody.parse({ que: 'llego', sitio: 'casa', ...north(90) })); // banda
  await takeIn(ctx, hereBody.parse({ que: 'llego', sitio: 'casa', ...north(300) })); // fuera
  await takeIn(ctx, hereBody.parse({ que: 'llego', sitio: 'casa', lat: 40, lon: -3, exactitud: 200 })); // vaga
  await takeIn(ctx, hereBody.parse({ que: 'llego', sitio: 'casa' })); // sin coordenadas: compatibilidad
  assert.deepEqual(jobs, [], 'solo la geovalla precisa confirmada apaga');
  await takeIn(ctx, hereBody.parse({ que: 'salgo', sitio: 'casa', ...north(300) }));
  assert.deepEqual(jobs, [], 'al salir no se enciende nada');
});

test('PC ya desconectado al llegar: no se encarga nada y consta', async () => {
  const { ctx, store, jobs } = harness([homePc({ online: false })]);
  await seedHome(ctx);
  await takeIn(ctx, hereBody.parse({ que: 'llego', sitio: 'casa', ...north(20) }));
  assert.deepEqual(jobs, []);
  assert.equal(record(store)?.status, 'ya_desconectado');
});

test('con trabajo en curso no apaga: avisa, consta y apaga cuando queda libre en casa', async () => {
  const pc = homePc({ sessions: [{ state: 'working' }] });
  const { ctx, store, jobs, notices } = harness([pc]);
  await seedHome(ctx);
  await takeIn(ctx, hereBody.parse({ que: 'llego', sitio: 'casa', ...north(20) }));
  assert.deepEqual(jobs, [], 'no se corta un agente trabajando');
  assert.equal(record(store)?.status, 'esperando_trabajo');
  assert.ok(notices.some((one) => /trabaj|en curso/i.test(`${one.title} ${one.text}`)), 'se avisa');
  pc.sessions = [];
  ctx.now = new Date(ctx.now.getTime() + 5 * 60_000);
  await tickHomePcOff(ctx);
  assert.deepEqual(jobs, [{ device: 'torre', action: 'shutdown' }], 'al quedar libre, con la llegada precisa ya registrada');
  assert.equal(record(store)?.status, 'encargado');
});

test('apagado se verifica por desconexión; si sigue en línea pasado el plazo, se avisa una vez', async () => {
  const pc = homePc();
  const { ctx, store, notices } = harness([pc]);
  await seedHome(ctx);
  await takeIn(ctx, hereBody.parse({ que: 'llego', sitio: 'casa', ...north(20) }));
  ctx.now = new Date(ctx.now.getTime() + 4 * 60_000);
  await tickHomePcOff(ctx);
  assert.equal(record(store)?.status, 'encargado', 'sigue en línea: aún no verificado');
  pc.online = false;
  await tickHomePcOff(ctx);
  assert.equal(record(store)?.status, 'verificado');
  assert.ok(notices.some((one) => /apagado|desconectado/i.test(`${one.title} ${one.text}`)));

  const stuck = homePc();
  const other = harness([stuck]);
  await seedHome(other.ctx);
  await takeIn(other.ctx, hereBody.parse({ que: 'llego', sitio: 'casa', ...north(20) }));
  other.ctx.now = new Date(other.ctx.now.getTime() + 20 * 60_000);
  await tickHomePcOff(other.ctx);
  await tickHomePcOff(other.ctx);
  assert.equal(record(other.store)?.status, 'sin_verificar');
  assert.equal(other.notices.filter((one) => /sigue en línea|no se ha apagado/i.test(`${one.title} ${one.text}`)).length, 1, 'un solo aviso');
});

test('varios ordenadores: el de casa por nombre; sin nombre claro no se adivina; sin permiso consta', async () => {
  const named = harness([homePc(), homePc({ id: 'portatil', name: 'Portátil' })]);
  await seedHome(named.ctx);
  await takeIn(named.ctx, hereBody.parse({ que: 'llego', sitio: 'casa', ...north(20) }));
  assert.deepEqual(named.jobs, [{ device: 'torre', action: 'shutdown' }]);

  const ambiguous = harness([homePc({ name: 'Torre' }), homePc({ id: 'mini', name: 'Mini' })]);
  await seedHome(ambiguous.ctx);
  await takeIn(ambiguous.ctx, hereBody.parse({ que: 'llego', sitio: 'casa', ...north(20) }));
  assert.deepEqual(ambiguous.jobs, [], 'no se apaga un ordenador adivinado');
  assert.equal(record(ambiguous.store)?.status, 'ambiguo');

  const noPerm = harness([homePc({ can: ['power'] })]);
  await seedHome(noPerm.ctx);
  await takeIn(noPerm.ctx, hereBody.parse({ que: 'llego', sitio: 'casa', ...north(20) }));
  assert.deepEqual(noPerm.jobs, []);
  assert.equal(record(noPerm.store)?.status, 'sin_permiso');
  assert.ok(noPerm.notices.length > 0, 'se avisa de que no deja apagarlo');
});

test('ordenador ver: versión del programa y estado del apagado al llegar; acuse de ritmo con versión', async () => {
  const { ctx } = harness([homePc()]);
  await seedHome(ctx);
  await takeIn(ctx, hereBody.parse({ que: 'llego', sitio: 'casa', ...north(20) }));
  const view: any = await ordenadorTools[0]!.run({ hacer: 'ver' }, ctx);
  const [pc] = view.result.ordenadores;
  assert.equal(pc.version, '2.1.0', 'sin versión no se distingue programa antiguo de acuse perdido');
  assert.equal(view.result.apagado_al_llegar?.status, 'encargado');
  const waiting = view.result.ritmo.esperando_acuse[0];
  assert.match(waiting?.porque ?? '', /2\.1\.0/, 'el acuse que falta dice con qué versión habla el PC');
});
