import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createPrivateKey, sign, X509Certificate, type KeyObject } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import model from '../data/alexa-es.json' with { type: 'json' };
import { DELETE as forget, GET as keys, POST as make } from '../src/app/api/devices/route.ts';
import { POST as signIn } from '../src/app/api/session/route.ts';
import { alexaRoute, utterance } from '../src/server/alexa.ts';
import { forgetAmazon, validCertUrl, verifyChain } from '../src/server/alexaVerify.ts';
import { askRoute } from '../src/server/askRoute.ts';
import { docId } from '../src/server/docs.ts';
import { telegramRoute } from '../src/server/telegram.ts';
import { webhookSecret } from '../src/server/telegramApi.ts';
import { call, EMAIL, say, token, World } from './fakes.ts';

const ORIGIN = 'https://helen.example';
const PASSWORD = 'una-clave-de-prueba';
const jobs: Array<() => Promise<void>> = [];
const later = (job: () => Promise<void>) => void jobs.push(job);
/** What is left for after the answer, until nothing is left. */
const settle = async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) await job();
};
const request = (where: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? 'GET' : 'POST') =>
  new Request(ORIGIN + where, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

let world: World;
beforeEach(() => {
  world = new World();
  jobs.length = 0;
  Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: PASSWORD, TELEGRAM_BOT_TOKEN: '1:prueba', TELEGRAM_OWNER_ID: '7', ALEXA_SKILL_ID: 'amzn1.ask.skill.suya' });
});

// ---------------------------------------------------------------- terminal and Siri

const ask = async (body: object, bearer = token()) => {
  const response = await askRoute(later)(request('/api/ask', body, { authorization: `Bearer ${bearer}` }));
  return { status: response.status, ...((await response.json()) as any) };
};

test('the terminal talks to the same Helen, and a yes with the id does it', async () => {
  world.add('Pan', { categoryId: 'compra' });
  world.list('compra', 'Compra');
  world.replies = [[call('compra', {})], say('Falta **pan**.\n- Mira https://ejemplo.es/x\n', '¿Algo más?')];
  const first = await ask({ text: 'qué falta', channel: 'cli', timeZone: 'Europe/Madrid' });
  assert.deepEqual([first.status, first.speech], [200, 'Falta pan. Mira. ¿Algo más?']);
  assert.equal(first.cards[0].items[0].title, 'Pan');
  assert.equal(world.doc('chat').turns.at(-1).channel, 'cli');

  world.add('Uno');
  world.add('Dos');
  world.replies = [[call('borrar_tareas', { cuales: ['uno', 'dos'] })]];
  const second = await ask({ text: 'borra uno y dos', channel: 'whatsapp' });
  assert.match(second.text, /\?$/);
  assert.ok(second.ask.id.length <= 200);
  assert.ok(!world.titled('Uno')!.deleted_at);
  world.replies = [say('Borradas las dos.')];
  assert.equal((await ask({ text: 'sí', channel: 'whatsapp', confirm: { id: second.ask.id, ok: true } })).text, 'Borradas las dos.');
  assert.ok(world.titled('Uno')!.deleted_at && world.titled('Dos')!.deleted_at);
});

test('a key for the iPhone: shown once, works alone, and dies when he removes it', async () => {
  const cookie = (await signIn(request('/api/session', { email: EMAIL, password: PASSWORD }), undefined)).headers.get('set-cookie')!.split(';')[0]!;
  const { token: key } = (await (await make(request('/api/devices', { name: 'iPhone' }, { cookie }), undefined)).json()) as any;
  assert.match(key, /^hln_[\w-]{55}$/);
  const list = async () => ((await (await keys(request('/api/devices', undefined, { cookie }), undefined)).json()) as any).devices;
  const [saved] = await list();
  assert.deepEqual(Object.keys(saved).sort(), ['createdAt', 'id', 'name']);
  assert.ok(!JSON.stringify([...world.lists.values()]).includes(key.slice(16)), 'his data does not hold the key');

  world.replies = [say('Hoy, nada.')];
  assert.equal((await ask({ text: 'qué tengo esta semana' }, key)).speech, 'Hoy, nada.');
  assert.equal(world.doc('chat').turns.at(-1).channel, 'siri');
  const forged = await ask({ text: 'hola' }, `${key.slice(0, -2)}AA`);
  assert.deepEqual([forged.status, forged.speech], [401, 'Esa clave ya no vale. Crea otra en los ajustes de Helen.']);
  await forget(request('/api/devices', { id: saved.id }, { cookie }, 'DELETE'), undefined);
  assert.equal((await ask({ text: 'hola' }, key)).status, 401);
  assert.deepEqual(await list(), []);
  assert.equal(world.replies.length, 0);

  assert.equal((await make(request('/api/devices', { name: 'x' }), undefined)).status, 401, 'nobody makes one without signing in');
  assert.equal((await make(request('/api/devices', { name: 'x' }, { cookie, origin: 'https://malo.example' }), undefined)).status, 403);
  delete process.env.RECORDATORIOS_PASSWORD;
  assert.equal((await make(request('/api/devices', { name: 'x' }, { cookie }), undefined)).status, 503);
});

test('who has no business here gets a sentence, not his data', async () => {
  assert.equal((await ask({ text: 'hola' }, token('otra@example.com', 'otra'))).status, 403);
  assert.match((await ask({ text: 'hola' }, '')).speech, /Falta la clave/);
  delete process.env.GEMINI_API_KEY;
  assert.match((await ask({ text: 'hola' })).speech, /GEMINI_API_KEY/);
});

// ---------------------------------------------------------------- Telegram

let update = 0;
async function writes(message: object, { chat = 7, from = chat, secret = webhookSecret(), id = (update += 1) }: { chat?: number; from?: number; secret?: string; id?: number } = {}) {
  const body = 'data' in message ? { update_id: id, callback_query: { id: 'q', from: { id: from }, message: { message_id: 5, chat: { id: chat } }, ...message } } : { update_id: id, message: { chat: { id: chat }, from: { id: from }, ...message } };
  const response = await telegramRoute(later)(request('/api/telegram', body, { 'x-telegram-bot-api-secret-token': secret }));
  await settle();
  return response.status;
}

test('Telegram: only his chat, only Telegram, and each message once', async () => {
  assert.equal(await writes({ text: 'hola' }, { secret: 'otro' }), 401);
  assert.equal(await writes({ text: 'hola' }, { chat: 8 }), 200);
  assert.equal(await writes({ text: 'hola' }, { chat: 7, from: 8 }), 200);
  assert.equal(world.telegram.length, 0);
  world.replies = [say('Hola, Eneko.')];
  assert.equal(await writes({ text: 'hola' }, { id: 1000 }), 200);
  assert.equal(await writes({ text: 'hola' }, { id: 1000 }), 200);
  assert.deepEqual(world.messages.map(({ text }) => text), ['Hola, Eneko.']);
  assert.equal(world.doc('chat').turns.at(-1).channel, 'telegram');
});

test('Telegram: his voice, a photo, and what she cannot read', async () => {
  world.pages.voz = 'ogg';
  world.pages.foto = 'jpg';
  world.pages.enorme = 'x'.repeat(3_000_001);
  world.replies = [say('¿Qué tiempo hace?'), say('Frío y sol.'), say('Un tique de 12 euros.')];
  await writes({ voice: { file_id: 'voz', mime_type: 'audio/ogg' } });
  await writes({ photo: [{ file_id: 'pequeña' }, { file_id: 'foto' }], caption: '¿Cuánto es?' });
  await writes({ document: { file_id: 'enorme', mime_type: 'application/pdf' } });
  await writes({ document: { file_id: 'x', mime_type: 'application/zip' } });
  await writes({ sticker: {} });
  assert.deepEqual(world.messages.map(({ text }) => text), ['Frío y sol.', 'Un tique de 12 euros.', 'Ese archivo pesa demasiado: hasta 3 MB.', 'De archivos solo entiendo fotos y PDF.', 'Eso no lo entiendo. Escríbeme, mándame un audio, una foto o un PDF.']);
  assert.match(JSON.stringify(world.asked.at(-1)!.body.contents.at(-1)), /image\/jpeg.*¿Cuánto es\?/);
});

test('Telegram: a question brings its buttons, and they work once', async () => {
  world.add('Uno');
  world.add('Dos');
  world.replies = [[call('borrar_tareas', { cuales: ['uno', 'dos'] })]];
  await writes({ text: 'borra uno y dos' });
  const [{ buttons }] = world.messages as [any];
  assert.equal(buttons.length, 2);
  assert.ok(!world.titled('Uno')!.deleted_at);
  world.replies = [say('Borradas.')];
  await writes({ data: buttons[0].callback_data });
  assert.ok(world.titled('Uno')!.deleted_at);
  await writes({ data: buttons[0].callback_data });
  await writes({ data: 'k:inventado' });
  assert.deepEqual(world.messages.slice(1).map(({ text }) => text), ['Borradas.']);
  assert.equal(world.telegram.filter(({ body }) => body.text === 'Ese botón ya no vale.').length, 2);
});

test('Telegram: a draft with its two buttons', async () => {
  const report = { device: { id: 'torre', name: 'Torre', kind: 'sobremesa' }, version: '1', tools: ['whatsapp'] };
  world.list(docId('pc'), '', { helen: { devices: { torre: { report, at: new Date().toISOString() } }, jobs: [] } });
  world.list(docId('contacts'), '', { helen: { contacts: [{ id: 'c', name: 'Javi', phone: '+34600112233' }] } });
  const draft = async () => {
    world.replies = [[call('redactar_whatsapp', { para: 'Javi', texto: 'Llego en diez minutos' })], say('Te lo dejo escrito.')];
    world.telegram.length = 0;
    await writes({ text: 'dile a Javi que llego en diez minutos' });
    const { text, buttons } = world.messages.at(-1)!;
    assert.equal(text, 'Para Javi\n\nLlego en diez minutos');
    assert.deepEqual(buttons.map((button) => button.text), ['Enviar', 'Cancelar']);
    return buttons.map((button) => button.callback_data);
  };
  const [, cancel] = await draft();
  await writes({ data: cancel });
  assert.equal(world.messages.at(-1)!.text, 'Vale, lo dejo.');
  assert.equal(world.doc('pc').jobs.length, 0);
  const [send] = await draft();
  await writes({ data: send });
  assert.equal(world.messages.at(-1)!.text, 'Se lo he pasado al ordenador, que lo manda ahora.');
  assert.deepEqual(world.doc('pc').jobs.map(({ kind, to, text }: any) => [kind, to, text]), [['whatsapp', '+34600112233', 'Llego en diez minutos']]);
});

test('Telegram: if the model fails he is told, without the token anywhere', async () => {
  world.replies = Array.from({ length: 8 }, () => ({ status: 503 }));
  await writes({ text: 'hola' });
  assert.equal(world.messages.length, 1);
  assert.ok(!world.messages[0]!.text.includes('1:prueba'));
});

// ---------------------------------------------------------------- Alexa

test('the model of the skill gives back whole sentences', () => {
  const { intents } = model.interactionModel.languageModel;
  const samples = intents.flatMap((intent) => intent.samples as string[]);
  assert.equal(new Set(samples).size, samples.length);
  for (const { name, samples: own } of intents as Array<{ name: string; samples: string[] }>) {
    assert.match(name, /^[A-Za-z_.]+$/);
    // Amazon refuses a free slot alone, or with anything but words around it.
    if (!name.startsWith('AMAZON.')) for (const sample of own) assert.match(sample, /^(?=.*\p{L}.*\{texto\}|\{texto\}.*\p{L})[\p{Ll} ]*\{texto\}[\p{Ll} ]*$/u);
  }
  const hear = (name: string, texto?: string) => utterance({ name, slots: { texto: { value: texto } } });
  assert.equal(hear('Di_borra', 'el pan'), 'borra el pan');
  assert.equal(hear('Di_a_la_compra', 'leche'), 'añade leche a la compra');
  assert.equal(hear('Di_que', 'tengo $& mañana'), 'qué tengo $& mañana');
  assert.equal(hear('HablarIntent', 'qué tengo mañana'), 'qué tengo mañana');
  assert.equal(hear('AMAZON.YesIntent'), 'sí');
  assert.equal(hear('AMAZON.FallbackIntent'), null);
});

test('where a certificate may come from', () => {
  assert.ok(validCertUrl('https://s3.amazonaws.com:443/echo.api/../echo.api/cert.pem'));
  for (const url of ['http://s3.amazonaws.com/echo.api/c.pem', 'https://notamazon.com/echo.api/c.pem', 'https://s3.amazonaws.com/EcHo.aPi/c.pem', 'https://s3.amazonaws.com:563/echo.api/c.pem', 'https://s3.amazonaws.com/echo.api/../c.pem', 'https://a:b@s3.amazonaws.com/echo.api/c.pem', 'x']) assert.ok(!validCertUrl(url), url);
});

const CERT = 'https://s3.amazonaws.com/echo.api/cert.pem';
const dir = mkdtempSync(path.join(tmpdir(), 'helen-certs-'));
after(() => rmSync(dir, { recursive: true, force: true }));
/** A root of our own, the certificate of "Amazon" and that of somebody else who wants to pass for a root. */
const certs = (() => {
  if (spawnSync('openssl', ['version']).status !== 0) return null;
  const run = (...args: string[]) => execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });
  const issue = (name: string, by: string, dns: string) => {
    run('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.csr`, '-subj', `/CN=${dns}`);
    writeFileSync(path.join(dir, 'ext.cnf'), `subjectAltName=DNS:${dns}\nbasicConstraints=CA:FALSE\n`);
    run('x509', '-req', '-in', `${name}.csr`, '-CA', `${by}.pem`, '-CAkey', `${by}.key`, '-CAcreateserial', '-out', `${name}.pem`, '-days', '30', '-extfile', 'ext.cnf');
  };
  run('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '30', '-subj', '/CN=Raiz', '-addext', 'keyUsage=critical,keyCertSign');
  issue('leaf', 'ca', 'echo-api.amazon.com');
  issue('other', 'ca', 'malo.example');
  issue('fake', 'other', 'echo-api.amazon.com');
  const pem = (name: string) => readFileSync(path.join(dir, `${name}.pem`), 'utf8');
  return { pem, key: (name: string) => createPrivateKey(readFileSync(path.join(dir, `${name}.key`))), root: new X509Certificate(pem('ca')) };
})();
const skip = certs ? false : 'no openssl here';

interface Said { type?: string; intent?: string; texto?: string; attributes?: object; skill?: string; at?: Date; id?: string; key?: KeyObject; tamper?: boolean }
let count = 0;
async function echo({ type = 'IntentRequest', intent, texto, attributes, skill = 'amzn1.ask.skill.suya', at = new Date(), id = `r${(count += 1)}`, key = certs!.key('leaf'), tamper }: Said, patience?: number) {
  const body = JSON.stringify({ session: { attributes, application: { applicationId: skill } }, request: { type, requestId: id, timestamp: at.toISOString(), ...(intent ? { intent: { name: intent, slots: { texto: { value: texto } } } } : {}) } });
  world.pages[CERT] ??= certs!.pem('leaf') + certs!.pem('ca');
  const response = await alexaRoute(later, { roots: [certs!.root], patience })(
    new Request(`${ORIGIN}/api/alexa`, { method: 'POST', headers: { signaturecertchainurl: CERT, 'signature-256': sign('sha256', Buffer.from(body), key).toString('base64') }, body: tamper ? `${body} ` : body }),
  );
  const answer = (await response.json()) as any;
  return { status: response.status, text: answer.response?.outputSpeech?.text, open: answer.response?.shouldEndSession === false, attributes: answer.sessionAttributes, directives: answer.response?.directives ?? [] };
}

test('Alexa: nobody but Amazon, for his skill, once and in time', { skip }, async () => {
  forgetAmazon();
  world.replies = [say('Hoy, nada.')];
  const good = { intent: 'Di_que', texto: 'tengo esta semana', id: 'uno' };
  assert.equal((await echo({ ...good, tamper: true })).status, 400);
  assert.equal((await echo({ ...good, key: certs!.key('other') })).status, 400);
  assert.equal((await echo({ ...good, skill: 'amzn1.ask.skill.otra' })).status, 400);
  assert.equal((await echo({ ...good, at: new Date(Date.now() - 200_000) })).status, 400);
  assert.equal(world.asked.length, 0);
  assert.deepEqual(await echo(good).then(({ status, text, open }) => [status, text, open]), [200, 'Hoy, nada.', false]);
  assert.equal((await echo(good)).status, 400, 'the same request again');
  assert.match(JSON.stringify(world.asked[0]!.body.contents.at(-1)), /qué tengo esta semana/);

  const now = new Date();
  const { pem, root } = certs!;
  assert.ok(verifyChain(pem('leaf'), now, [root]), 'the root does not need to come');
  assert.throws(() => verifyChain(pem('leaf') + pem('ca'), now, []), /unknown root/);
  assert.throws(() => verifyChain(pem('leaf') + pem('ca'), new Date('2100-01-01'), [root]), /expired/);
  assert.throws(() => verifyChain(pem('other') + pem('ca'), now, [root]), /somebody else/);
  assert.throws(() => verifyChain(pem('fake') + pem('other') + pem('ca'), now, [root]), /broken chain/, 'whoever has a certificate cannot give others theirs');
  assert.throws(() => verifyChain('', now, [root]), /empty/);
});

test('Alexa: called by her name she keeps listening until he says so', { skip }, async () => {
  const hello = await echo({ type: 'LaunchRequest' });
  assert.deepEqual([hello.text, hello.open, hello.directives[0].slotToElicit], ['Dime.', true, 'texto']);
  world.replies = [say('Mañana, el dentista.')];
  const answer = await echo({ intent: 'HablarIntent', texto: 'qué tengo mañana por la tarde', attributes: hello.attributes });
  assert.deepEqual([answer.text, answer.open], ['Mañana, el dentista.', true]);
  assert.deepEqual(await echo({ intent: 'AMAZON.FallbackIntent', attributes: hello.attributes }).then(({ open }) => open), true);
  for (const bye of [{ intent: 'AMAZON.StopIntent' }, { intent: 'HablarIntent', texto: 'nada más' }]) assert.deepEqual(await echo({ ...bye, attributes: hello.attributes }).then(({ text, open }) => [text, open]), ['Hasta luego.', false]);
  assert.equal((await echo({ type: 'SessionEndedRequest' })).text, undefined);
});

test('Alexa: she asks, waits for his yes and does it', { skip }, async () => {
  world.add('Uno');
  world.add('Dos');
  world.replies = [[call('borrar_tareas', { cuales: ['uno', 'dos'] })]];
  const asked = await echo({ intent: 'Di_borra', texto: 'uno y dos' });
  assert.ok(asked.open && /\?$/.test(asked.text), asked.text);
  world.replies = [say('Borradas.')];
  assert.deepEqual(await echo({ intent: 'AMAZON.YesIntent' }).then(({ text, open }) => [text, open]), ['Borradas.', false]);
  assert.ok(world.titled('Uno')!.deleted_at);
});

test('Alexa: what takes long goes on, and reaches Telegram', { skip }, async () => {
  world.replies = [say('La respuesta larga.')];
  world.thinks = 30;
  assert.equal((await echo({ intent: 'Di_busca', texto: 'algo difícil' }, 5)).text, 'Sigo con ello, te lo mando a Telegram.');
  await settle();
  assert.deepEqual(world.messages.map(({ text }) => text), ['Lo del Echo\nLa respuesta larga.']);
});
