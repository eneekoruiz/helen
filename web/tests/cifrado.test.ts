import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeCode, contents, forgetKeys, isLockedDoc, readable, recover, sealAll, sealing, tidy, unsealAll } from '../src/server/cipher.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { docId, NO_CONTACTS, NO_MEMORY } from '../src/server/docs.ts';
import { ApiError } from '../src/server/http.ts';
import { RemoteStore, resetCopies } from '../src/server/recordatorios.ts';
import { tick } from '../src/server/tick.ts';
import { NOW, token, World } from './fakes.ts';

/** Another server, with nothing in its memory. */
async function open(): Promise<Context> {
  resetCopies();
  forgetKeys();
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: NOW, timeZone: 'Europe/Madrid' });
}
const facts = (ctx: Context) => ctx.docs.read('memory', NO_MEMORY).facts.map(({ text }) => text);
const learn = (ctx: Context, text: string) => ctx.docs.update('memory', NO_MEMORY, (doc) => ({ ...doc, facts: [...doc.facts, { id: text, text, at: NOW.toISOString() }] }));
const all = (world: World) => JSON.stringify([...world.lists.values()]);
const locked = (world: World, ...names: string[]) => names.map((name) => typeof world.doc(name)?.sealed === 'string');

async function his(): Promise<{ world: World; code: string }> {
  const world = new World();
  const ctx = await open();
  await learn(ctx, 'Es alérgico a las nueces');
  await ctx.docs.update('contacts', NO_CONTACTS, () => ({ contacts: [{ id: 'c1', name: 'Ane', phone: '+34600112233' }] }));
  return { world, code: await sealAll(ctx.store, NOW) };
}

test('whoever takes his database reads nothing of what she keeps, and she reads all of it', async () => {
  const { world, code } = await his();
  assert.match(code, /^(?:[2-9A-HJKMNP-Z]{4}-){5}[2-9A-HJKMNP-Z]{4}$/);
  assert.deepEqual(locked(world, 'memory', 'contacts'), [true, true]);
  for (const secret of ['nueces', 'Ane', '600112233', code, code.replace(/-/g, '')]) assert.ok(!all(world).includes(secret), secret);
  const ctx = await open();
  assert.deepEqual(facts(ctx), ['Es alérgico a las nueces']);
  // What is written from now on is born locked, and no two times the same.
  await learn(ctx, 'Le gusta el frontón');
  const once = world.doc('memory').sealed;
  await learn(ctx, 'De paso');
  await ctx.docs.update('memory', NO_MEMORY, (doc) => ({ ...doc, facts: doc.facts.slice(0, -1) }));
  assert.ok(!all(world).includes('frontón'));
  assert.notEqual(world.doc('memory').sealed, once);
  assert.deepEqual(facts(await open()), ['Es alérgico a las nueces', 'Le gusta el frontón']);
  await assert.rejects(sealAll(ctx.store, NOW), /ya están cifrados/);
});

test('one document cannot be passed off as another, nor touched', async () => {
  const { world } = await his();
  const [memory, contacts] = [world.lists.get(docId('memory'))!, world.lists.get(docId('contacts'))!];
  const good = memory.helen;
  memory.helen = contacts.helen;
  const moved = await open();
  assert.throws(() => facts(moved));
  const bytes = Buffer.from(good.sealed, 'base64');
  bytes[20]! ^= 1;
  memory.helen = { sealed: bytes.toString('base64') };
  const touched = await open();
  assert.throws(() => facts(touched));
  memory.helen = good;
  assert.equal(facts(await open()).length, 1);
});

test('the day the key of the server changes, his code opens them again, and only his', async () => {
  const { world, code } = await his();
  process.env.HELEN_SECRET = 'otro-secreto';
  const ctx = await open();
  assert.equal(readable(ctx.store), false);
  assert.throws(() => facts(ctx), (error: unknown) => error instanceof ApiError && error.status === 423 && error.extra.why === 'llave');
  // Nothing is written over what cannot be read.
  await assert.rejects(learn(ctx, 'Pisado'), /cifrados/);
  assert.equal(await recover(ctx.store, 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA'), false);
  assert.equal(await recover(ctx.store, ` ${code.toLowerCase().replace(/-/g, ' ')} `), true, 'as he copies it by hand');
  assert.deepEqual(facts(await open()), ['Es alérgico a las nueces']);
  process.env.HELEN_SECRET = 'secreto-de-prueba';
  assert.equal(readable((await open()).store), false, 'the key now belongs to the new server');
  assert.deepEqual(locked(world, 'memory'), [true]);
});

test('another code leaves the one before worthless', async () => {
  const { code } = await his();
  const again = await changeCode((await open()).store);
  assert.notEqual(again, code);
  process.env.HELEN_SECRET = 'otro-secreto';
  assert.equal(await recover((await open()).store, code), false);
  assert.equal(await recover((await open()).store, again), true);
});

test('they can be left as they were, with nothing of the lock behind', async () => {
  const { world } = await his();
  await unsealAll((await open()).store);
  assert.deepEqual(locked(world, 'memory', 'contacts'), [false, false]);
  assert.ok(world.lists.get('user_preferences_helen_keys')!.deleted_at);
  const ctx = await open();
  assert.equal(sealing(ctx.store), null);
  assert.deepEqual(facts(ctx), ['Es alérgico a las nueces']);
  await assert.rejects(changeCode(ctx.store), /no están cifrados/);
});

test('cut in the middle, everything still reads and the heartbeat finishes it', async () => {
  const { world } = await his();
  // Written by a version from before, or by a server that was locking them when it was switched off.
  world.list(docId('memory'), '', { helen: { facts: [{ id: 'x', text: 'Juega a pala', at: NOW.toISOString() }] }, version: 9 });
  const ctx = await open();
  assert.deepEqual(facts(ctx), ['Juega a pala']);
  await tick(ctx);
  assert.deepEqual(locked(world, 'memory'), [true]);
  assert.deepEqual(facts(await open()), ['Juega a pala']);
  await tidy((await open()).store);
  const { sealed } = world.doc('memory');
  await tidy((await open()).store);
  assert.equal(world.doc('memory').sealed, sealed, 'with nothing left to do, nothing is written');
});

test('a plain document with its own sealed field is not this lock (Philips, Meross)', () => {
  // Philips keeps { sealed, email, devices } when document sealing is off.
  // Reading that as a cipher wrapper locked everything («llave cambiada») the
  // moment the purifier connected, so the connection looked unpersisted.
  const helen = { sealed: 'cuenta-sellada', email: 'eneko@example.com', devices: ['Dormitorio'] };
  assert.equal(isLockedDoc(helen), false);
  assert.equal(isLockedDoc({ sealed: 'envoltorio' }), true);
  const data = { lists: new Map([[docId('philips' as never), { id: docId('philips' as never), helen }]]) } as never;
  assert.deepEqual(contents(data, docId('philips' as never)), helen);
});
