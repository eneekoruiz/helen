import assert from 'node:assert/strict';
import { test } from 'node:test';

import { afterCall, joinHeard, pickVoice, silenceToSend, speakable, takeSentences, visemeAt } from '../../src/lib/speech.ts';

test('the dictation of Android repeats the phrase and it is written once', () => {
  assert.equal(joinHeard(['apunta', 'apunta que', 'apunta que mañana']), 'apunta que mañana');
  assert.equal(joinHeard(['Apunta que mañana', ' tengo dentista ']), 'Apunta que mañana tengo dentista');
  assert.equal(joinHeard(['', '  ']), '');
});

test('she answers to her name however the dictation writes it', () => {
  assert.equal(afterCall('oye Helen qué tengo hoy'), 'qué tengo hoy');
  assert.equal(afterCall('Oye, Ellen, apunta leche'), 'apunta leche');
  assert.equal(afterCall('hola elena'), '');
  assert.equal(afterCall('y entonces oye elen pon música oye elen para'), 'para');
  assert.equal(afterCall('ayer vi a Helen en clase'), null);
  assert.equal(afterCall('oye helenística es una asignatura'), null);
});

test('a short order is sent sooner than somebody thinking aloud', () => {
  assert.ok(silenceToSend('apunta leche') < silenceToSend('pues mira que el jueves tengo que ir a lo del'));
});

test('starts talking with the first complete sentence', () => {
  assert.deepEqual(takeSentences('Hecho, lo tienes. El jueves a las 17.30 te', false), { ready: ['Hecho, lo tienes.'], rest: 'El jueves a las 17.30 te' });
  assert.deepEqual(takeSentences('Ya. Te aviso el jueves', true), { ready: ['Ya. Te aviso el jueves'], rest: '' });
  assert.deepEqual(takeSentences('- Leche\n- Pan', true), { ready: ['- Leche', '- Pan'], rest: '' });
  assert.deepEqual(takeSentences('', true), { ready: [], rest: '' });
});

test('what only makes sense on screen is not read aloud', () => {
  assert.equal(speakable('**Hecho** ✅ mira [la web](https://a.es/x) o https://b.es'), 'Hecho mira la web o');
  assert.equal(speakable('- Leche\n• Pan'), 'Leche\nPan');
});

test('the mouth follows the vowels and closes for b, m and p', () => {
  assert.equal(visemeAt('mamá', 0), 'm');
  assert.equal(visemeAt('mamá', 3), 'a');
  assert.equal(visemeAt('sol', 0), 'o');
  assert.equal(visemeAt('hola, tú', 4), 'sil');
  assert.equal(visemeAt('hola', 99), 'e');
});

test('prefers a natural Spanish voice from Spain and respects his choice', () => {
  const voices = [
    { name: 'Google US English', lang: 'en-US' },
    { name: 'Microsoft Pablo - Spanish (Spain)', lang: 'es-ES' },
    { name: 'Microsoft Elvira Online (Natural)', lang: 'es-ES' },
    { name: 'Paulina', lang: 'es-MX' },
  ];
  assert.equal(pickVoice(voices)?.name, 'Microsoft Elvira Online (Natural)');
  assert.equal(pickVoice(voices, 'Paulina')?.name, 'Paulina');
  assert.equal(pickVoice(voices, 'Ya no existe')?.name, 'Microsoft Elvira Online (Natural)');
  assert.equal(pickVoice(voices.slice(0, 1)), null);
});
