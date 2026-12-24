import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { added, proved } from '../src/server/faces.ts';

// ---------------------------------------------------------------- his face, from the app

/** The same file that the tests of Swift and Kotlin read: what they write is this, byte by byte. */
const vector = JSON.parse(readFileSync(new URL('../../app/tests/passkey.json', import.meta.url), 'utf8')) as {
  host: string;
  origin: string;
  add: Record<'challenge' | 'id' | 'key' | 'client' | 'auth', string>;
  show: Record<'challenge' | 'id' | 'client' | 'auth' | 'signature', string>;
};
const url = (data: Buffer | string) => Buffer.from(data).toString('base64url');
const sha = (data: Buffer | string) => createHash('sha256').update(data).digest();
/** `Passkey` of the app, in here. */
const client = (type: string, challenge: string, origin: string) => Buffer.from(`{"type":"${type}","challenge":"${challenge}","origin":"${origin}","crossOrigin":false}`);
const auth = (host: string, id?: Buffer) => Buffer.concat([sha(host), Buffer.from([id ? 0x45 : 0x05, 0, 0, 0, 0]), ...(id ? [Buffer.alloc(16), Buffer.from([id.length >> 8, id.length & 0xff]), id] : [])]);

test('the server takes what the app signs, and only for what it was asked', () => {
  const { origin, add, show } = vector;
  const face = { ...added(add, { challenge: add.challenge, origin }), name: 'iPhone con la app', at: '' };
  assert.deepEqual([face.id, face.key], [add.id, add.key]);
  proved(face, show, { challenge: show.challenge, origin });

  assert.throws(() => proved(face, show, { challenge: add.challenge, origin }), 'another question');
  assert.throws(() => proved(face, show, { challenge: show.challenge, origin: 'https://otra.example' }), 'another address');
  assert.throws(() => proved(face, { ...show, signature: url(randomBytes(70)) }, { challenge: show.challenge, origin }), 'another signature');
  assert.throws(() => added({ ...add, auth: show.auth }, { challenge: add.challenge, origin }), 'a key that is not new');
});

test('the way the app writes it is the one of the file, and works with any key and address', () => {
  const { host, add, show } = vector;
  assert.equal(url(client('webauthn.create', add.challenge, vector.origin)), add.client);
  assert.equal(url(auth(host, Buffer.from(add.id, 'base64url'))), add.auth);
  assert.equal(url(auth(host)), show.auth);

  const [origin, id, challenge] = ['https://helen.example:8443', randomBytes(16), url(randomBytes(32))];
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const key = url(publicKey.export({ format: 'der', type: 'spki' }));
  const face = { ...added({ id: url(id), key, client: url(client('webauthn.create', challenge, origin)), auth: url(auth('helen.example', id)) }, { challenge, origin }), name: '', at: '' };
  const [asked, seen] = [client('webauthn.get', challenge, origin), auth('helen.example')];
  proved(face, { client: url(asked), auth: url(seen), signature: url(sign('sha256', Buffer.concat([seen, sha(asked)]), privateKey)) }, { challenge, origin });
});
