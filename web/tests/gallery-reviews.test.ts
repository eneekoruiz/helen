import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { POST as make } from '../src/app/api/devices/route.ts';
import { POST as signIn } from '../src/app/api/session/route.ts';
import { agentV2Routes } from '../src/server/agentV2.ts';
import { resetCopies, resetService } from '../src/server/recordatorios.ts';
import { EMAIL, token, World } from './fakes.ts';

const ORIGIN = 'https://helen.example';
const PASSWORD = 'una-clave-de-prueba';
const request = (where: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? 'GET' : 'POST') =>
  new Request(ORIGIN + where, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const json = async (response: Response) => ({ status: response.status, body: (await response.json()) as any });
const auth = (key: string) => ({ authorization: `Bearer ${key}` });
const owner = () => auth(token());
const params = (id: string) => ({ params: Promise.resolve({ id }) });

let world: World;
let cookie: string;
beforeEach(async () => {
  world = new World();
  resetCopies();
  resetService();
  Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: PASSWORD });
  cookie = (await signIn(request('/api/session', { email: EMAIL, password: PASSWORD }), undefined)).headers.get('set-cookie')!.split(';')[0]!;
});

async function galleryKey(): Promise<string> {
  const reply = await json(
    await make(request('/api/devices', { name: 'Smart Gallery', agent: { scopes: ['gallery:review'], expiresDays: 90 } }, { cookie }), undefined),
  );
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  return reply.body.token;
}

const report = (overrides: Record<string, unknown> = {}) => ({
  summary: 'Cribadas las fotos nuevas; nada borrado.',
  newPhotos: { count: 42, since: '2026-12-01', classified: 40, unclassified: 2 },
  classifications: [
    { label: 'Familia', count: 25 },
    { label: 'Viajes/2026', count: 15 },
  ],
  totals: { photos: 1200, videos: 30, totalBytes: 5_000_000_000 },
  duplicates: { groups: 3, files: 7, recoverableBytes: 20_000_000, examples: [{ hash: 'abcdef0123456789', relativePath: 'Familia/IMG_0001.jpg' }] },
  bursts: { groups: 2, photos: 18, recoverableBytes: 30_000_000 },
  recoverableBytes: 50_000_000,
  corrections: [
    {
      action: 'mover_carpeta',
      ref: { hash: '0123456789abcdef', relativePath: 'entrada/IMG_0002.jpg' },
      from: 'entrada',
      to: 'Familia',
      confidence: 0.97,
    },
    {
      action: 'reasignar_persona',
      ref: { hash: 'fedcba9876543210' },
      from: 'Sin clasificar',
      to: 'Familia',
      confidence: 0.93,
    },
  ],
  doubtful: [
    {
      ref: { hash: 'aaaa1111bbbb2222', relativePath: 'entrada/IMG_0003.jpg' },
      reason: 'Cara parecida a dos personas de la agrupación',
      suggestedPerson: 'Familia',
      confidence: 0.62,
    },
  ],
  proposals: [
    { kind: 'duplicadas', title: 'Borrar duplicadas exactas', files: 4, recoverableBytes: 20_000_000 },
  ],
  ...overrides,
});

async function createAndClaim(key: string, month: string, body: Record<string, unknown> = {}) {
  const created = await json(
    await agentV2Routes.createGalleryReview(request('/api/agent/v2/gallery/reviews', { month, ...body }, auth(key)), undefined),
  );
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.review.id;
  const claimed = await json(
    await agentV2Routes.claimGalleryReview(request(`/api/agent/v2/gallery/reviews/${id}/claim`, { worker: 'helen-local' }, auth(key)), params(id)),
  );
  assert.equal(claimed.status, 200, JSON.stringify(claimed.body));
  return { id, created, claimed };
}

test('gallery:review is a narrow scope and the monthly order is idempotent by month, via Drive by default', async () => {
  const key = await galleryKey();
  assert.equal((await json(await agentV2Routes.listReminders(request('/api/agent/v2/reminders', undefined, auth(key)), undefined))).status, 403, 'no reminders');
  assert.equal((await json(await agentV2Routes.listJobs(request('/api/agent/v2/jobs', undefined, auth(key)), undefined))).status, 403, 'no job queue');
  assert.equal(
    (await json(await agentV2Routes.listFinanceRequests(request('/api/agent/v2/finance/requests', undefined, auth(key)), undefined))).status,
    403,
    'no finance requests',
  );

  const created = await json(
    await agentV2Routes.createGalleryReview(request('/api/agent/v2/gallery/reviews', { month: '2027-01' }, auth(key)), undefined),
  );
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.review.status, 'pendiente');
  assert.equal(created.body.review.via, 'drive', 'Drive first: the PC may be off');
  assert.equal(created.body.review.driveUpload, false, 'uploading images to Drive is off by default');
  assert.equal(created.body.review.entradaFolder, 'Espiritualismo/Galería/Entrada - cribado fotos');
  assert.equal(created.body.review.confidenceThreshold, 0.9);
  assert.match(created.body.instructions, /Nada de borrar sin el OK de Eneko/);

  const again = await json(
    await agentV2Routes.createGalleryReview(request('/api/agent/v2/gallery/reviews', { month: '2027-01' }, auth(key)), undefined),
  );
  assert.equal(again.status, 200);
  assert.equal(again.body.idempotent, true);
  assert.equal(again.body.review.id, created.body.review.id, 'same month, same order');

  const reminder = [...world.tasks.values()].find((task) => String(task.title).includes('Smart Gallery 2027-01'))!;
  assert.ok(reminder, 'visible in his reminders app');
  assert.deepEqual(reminder.tags, ['#smart-gallery'], 'not in the #lo_hace_helen queue');

  const listed = await json(await agentV2Routes.listGalleryReviews(request('/api/agent/v2/gallery/reviews?status=pendiente', undefined, auth(key)), undefined));
  assert.equal(listed.body.reviews.length, 1);
  const got = await json(
    await agentV2Routes.getGalleryReview(request(`/api/agent/v2/gallery/reviews/${created.body.review.id}`, undefined, owner()), params(created.body.review.id)),
  );
  assert.equal(got.body.review.status, 'pendiente');
  assert.equal(
    (await json(await agentV2Routes.getGalleryReview(request('/api/agent/v2/gallery/reviews/gal_nope', undefined, auth(key)), params('gal_nope')))).status,
    404,
  );
});

test('claim, report with corrections and doubtful queue, then reconcile on the PC', async () => {
  const key = await galleryKey();
  const { id, claimed } = await createAndClaim(key, '2027-02');
  assert.equal(claimed.body.review.status, 'en_curso');
  assert.match(claimed.body.instructions, /cola de dudosas/);

  const conflict = await json(
    await agentV2Routes.claimGalleryReview(request(`/api/agent/v2/gallery/reviews/${id}/claim`, { worker: 'otro' }, auth(key)), params(id)),
  );
  assert.equal(conflict.status, 409, 'a live lease belongs to its worker');

  const done = await json(
    await agentV2Routes.reportGalleryReview(
      request(`/api/agent/v2/gallery/reviews/${id}/report`, { worker: 'helen-local', report: report() }, { ...auth(key), 'idempotency-key': 'informe-2027-02' }),
      params(id),
    ),
  );
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.review.status, 'hecho');
  assert.equal(done.body.review.reconciliacion, 'pendiente', 'screened via Drive: the PC reconciles when it wakes');
  assert.equal(done.body.review.report.newPhotos.count, 42);
  assert.equal(done.body.review.report.corrections[0].reversible, true, 'every automatic correction is reversible');
  assert.equal(done.body.review.report.proposals[0].requiresApproval, true, 'cleanups are only proposed');
  assert.equal(done.body.review.report.doubtful.length, 1, 'doubtful queue for Eneko');
  assert.ok(!JSON.stringify(done.body).includes('/home/'), 'no full paths leave in the report');

  const retry = await json(
    await agentV2Routes.reportGalleryReview(
      request(`/api/agent/v2/gallery/reviews/${id}/report`, { worker: 'helen-local', report: report() }, { ...auth(key), 'idempotency-key': 'informe-2027-02' }),
      params(id),
    ),
  );
  assert.equal(retry.body.idempotent, true, 'same report key, same result');

  const reminder = [...world.tasks.values()].find((task) => String(task.title).includes('Smart Gallery 2027-02'))!;
  assert.match(String(reminder.description ?? ''), /Nada se ha borrado/);
  assert.match(String(reminder.description ?? ''), /Dudosas esperando tu decisión: 1/);

  const reconciled = await json(
    await agentV2Routes.reconcileGalleryReview(request(`/api/agent/v2/gallery/reviews/${id}/reconcile`, { worker: 'helen-local' }, auth(key)), params(id)),
  );
  assert.equal(reconciled.body.review.reconciliacion, 'hecha');
  const twice = await json(
    await agentV2Routes.reconcileGalleryReview(request(`/api/agent/v2/gallery/reviews/${id}/reconcile`, { worker: 'helen-local' }, auth(key)), params(id)),
  );
  assert.equal(twice.body.idempotent, true);
});

test('the report cannot smuggle photos, full paths, low-confidence corrections or Drive uploads', async () => {
  const key = await galleryKey();
  const { id } = await createAndClaim(key, '2027-03');
  const send = async (body: unknown) =>
    json(await agentV2Routes.reportGalleryReview(request(`/api/agent/v2/gallery/reviews/${id}/report`, body, auth(key)), params(id)));

  const absolute = await send({
    worker: 'helen-local',
    report: report({ duplicates: { groups: 1, files: 2, recoverableBytes: 1, examples: [{ hash: 'abcdef0123456789', relativePath: '/home/eneko/fotos/IMG.jpg' }] } }),
  });
  assert.equal(absolute.status, 400, 'absolute paths are refused');

  const photoUrl = await send({
    worker: 'helen-local',
    report: report({ doubtful: [{ ref: { hash: 'aaaa1111bbbb2222', url: 'https://example.com/foto.jpg' }, reason: 'dudosa' }] }),
  });
  assert.equal(photoUrl.status, 400, 'extra fields like a photo URL are refused');

  const low = await send({
    worker: 'helen-local',
    report: report({
      corrections: [{ action: 'mover_carpeta', ref: { hash: '0123456789abcdef' }, from: 'entrada', to: 'Familia', confidence: 0.7 }],
    }),
  });
  assert.equal(low.status, 400, 'below the threshold it goes to the doubtful queue, not applied');
  assert.match(low.body.message ?? '', /dudosas/);

  const uploaded = await send({ worker: 'helen-local', report: report({ drive: { enabled: true, uploaded: 5 } }) });
  assert.equal(uploaded.status, 400, 'driveUpload was off in this order');

  const still = await json(await agentV2Routes.getGalleryReview(request(`/api/agent/v2/gallery/reviews/${id}`, undefined, auth(key)), params(id)));
  assert.equal(still.body.review.status, 'en_curso', 'a refused report changes nothing');

  const failed = await json(
    await agentV2Routes.failGalleryReview(
      request(`/api/agent/v2/gallery/reviews/${id}/fail`, { worker: 'helen-local', error: 'Drive no responde' }, auth(key)),
      params(id),
    ),
  );
  assert.equal(failed.body.review.status, 'error');

  const reclaimed = await json(
    await agentV2Routes.claimGalleryReview(request(`/api/agent/v2/gallery/reviews/${id}/claim`, { worker: 'helen-local' }, auth(key)), params(id)),
  );
  assert.equal(reclaimed.body.review.status, 'en_curso', 'an errored order can be retried');
  assert.equal(reclaimed.body.review.attempts, 2);
});

test('via pc needs no reconciliation, and driveUpload can be opted in per order', async () => {
  const key = await galleryKey();
  const pc = await createAndClaim(key, '2027-04', { via: 'pc' });
  const done = await json(
    await agentV2Routes.reportGalleryReview(
      request(`/api/agent/v2/gallery/reviews/${pc.id}/report`, { worker: 'helen-local', report: report() }, auth(key)),
      params(pc.id),
    ),
  );
  assert.equal(done.body.review.reconciliacion, 'no_aplica');
  const reconcile = await json(
    await agentV2Routes.reconcileGalleryReview(request(`/api/agent/v2/gallery/reviews/${pc.id}/reconcile`, { worker: 'helen-local' }, auth(key)), params(pc.id)),
  );
  assert.equal(reconcile.status, 409, 'nothing to reconcile when screened on the PC');

  const drive = await createAndClaim(key, '2027-05', { driveUpload: true });
  const uploaded = await json(
    await agentV2Routes.reportGalleryReview(
      request(
        `/api/agent/v2/gallery/reviews/${drive.id}/report`,
        { worker: 'helen-local', report: report({ drive: { enabled: true, uploaded: 12 } }) },
        auth(key),
      ),
      params(drive.id),
    ),
  );
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.body));
  assert.equal(uploaded.body.review.report.drive.uploaded, 12);
});
