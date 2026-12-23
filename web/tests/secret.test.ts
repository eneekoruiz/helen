import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Turn } from '../src/lib/contract.ts';
import { DOTS, nameSecret, secretIn, secretSaid } from '../src/lib/secret.ts';

/** What he says, and then: value, service and user. */
const GIVEN: Array<[string, string, string?, string?]> = [
  ['apunta que la de Netflix es perro123', 'perro123', 'Netflix'],
  ['la contraseña de netflix es perro', 'perro', 'Netflix'],
  ['contraseña netflix perro123', 'perro123', 'Netflix'],
  ['netflix contraseña perro123', 'perro123', 'Netflix'],
  ['netflix: perro123', 'perro123', 'Netflix'],
  ['apunta netflix perro123', 'perro123', 'Netflix'],
  ['contraseña:perro123', 'perro123'],
  ['password: hunter2', 'hunter2'],
  ['mi contraseña es perro123', 'perro123'],
  ['la contra de netflix es perro123', 'perro123', 'Netflix'],
  ['guárdame la contraseña perro123 de Netflix', 'perro123', 'Netflix'],
  ['la contraseña es perro123 para netflix', 'perro123', 'Netflix'],
  ['la contraseña es perro123, la de netflix', 'perro123', 'Netflix'],
  ['pon perro123 como contraseña de netflix', 'perro123', 'Netflix'],
  ['perro123 es la contraseña de netflix', 'perro123', 'Netflix'],
  ['en Netflix he puesto de contraseña perro123', 'perro123', 'Netflix'],
  ['ponle a netflix la contraseña perro123', 'perro123', 'Netflix'],
  ['la contraseña que tengo en netflix es perro123', 'perro123', 'Netflix'],
  ['he cambiado la contraseña de Netflix a perro123', 'perro123', 'Netflix'],
  ['he cambiado la contraseña de netflix, ahora es perro123', 'perro123', 'Netflix'],
  ['a partir de ahora la contraseña de netflix es perro123', 'perro123', 'Netflix'],
  ['¿me guardas la contraseña de Netflix? es perro123', 'perro123', 'Netflix'],
  ['¡apunta la contraseña de netflix, perro123!', 'perro123', 'Netflix'],
  ['oye helen apunta la contraseña de spotify que es gato456 gracias', 'gato456', 'Spotify'],
  ['me ha dicho Ane que la contraseña del wifi es casa1234', 'casa1234', 'Wifi'],
  ['la contraseña del wifi es casa1234 que me la ha dado Ane', 'casa1234', 'Wifi'],
  ['la contraseña del wifi es casa 1234', 'casa 1234', 'Wifi'],
  ['la wifi es casa1234', 'casa1234', 'Wifi'],
  ['la del wifi es 12345678', '12345678', 'Wifi'],
  ['para el wifi de casa la contraseña es casa1234', 'casa1234', 'Wifi de casa'],
  ['apúntame la clave Abc123! para el wifi', 'Abc123!', 'Wifi'],
  ['la contraseña de la web de la uni es Uni2026!', 'Uni2026!', 'Web de la uni'],
  ['la contraseña para entrar en la intranet es Intra2026', 'Intra2026', 'Intranet'],
  ['guarda en el gestor la contraseña de Steam, es P@ssw0rd', 'P@ssw0rd', 'Steam'],
  ['la contraseña de Netflix es caballo correcto batería grapa', 'caballo correcto batería grapa', 'Netflix'],
  ['la contraseña de netflix es «perro loco»', 'perro loco', 'Netflix'],
  ['la contraseña de office365 es perro123', 'perro123', 'Office365'],
  ['mi clave del banco es 1234', '1234', 'Banco'],
  ['contraseña del portátil 1234', '1234', 'Portátil'],
  ['usuario ane contraseña perro123', 'perro123', undefined, 'ane'],
  ['mi usuario de netflix es ane y la contraseña es perro123', 'perro123', 'Netflix', 'ane'],
  ['mi usuario de Netflix es ane@example.com y la contraseña perro123', 'perro123', 'Netflix', 'ane@example.com'],
  ['la contraseña de netflix es perro123 con el usuario ane@example.com', 'perro123', 'Netflix', 'ane@example.com'],
  ['apunta esto: netflix, usuario ane, contraseña perro123', 'perro123', 'Netflix', 'ane'],
  ['guarda esto en mi gestor de contraseñas: netflix, ane@example.com, perro123', 'perro123', 'Netflix', 'ane@example.com'],
  ['ane@example.com:perro123', 'perro123', undefined, 'ane@example.com'],
  ['Netflix\nusuario: ane@example.com\ncontraseña: perro123', 'perro123', 'Netflix', 'ane@example.com'],
  ['Netflix\nane@example.com\nperro123', 'perro123', 'Netflix', 'ane@example.com'],
  ['Contraseña de Netflix\nperro123', 'perro123', 'Netflix'],
];
const CODES: Array<[string, string, string]> = [
  ['el pin del móvil es 4821', '4821', 'Un PIN de Móvil'],
  ['pin 4821', '4821', 'Un PIN'],
  ['el pin de la tarjeta es 4 8 2 1', '4821', 'Un PIN de Tarjeta'],
  ['el pin de la tarjeta es cuatro ocho dos uno', '4821', 'Un PIN de Tarjeta'],
  ['me han cambiado el pin de la tarjeta a 4821', '4821', 'Un PIN de Tarjeta'],
  ['el código del portal es 4512B', '4512B', 'Un código de Portal'],
  ['código de la alarma 9921', '9921', 'Un código de Alarma'],
  ['la combinación del candado es 372', '372', 'Un código de Candado'],
];

test('a password, whatever way he gives it, with its place and its user', () => {
  for (const [said, value, service, user] of GIVEN) {
    const found = secretIn(said);
    assert.deepEqual(found?.secrets, [{ what: 'contraseña', value, ...(service ? { service } : {}), ...(user ? { user } : {}) }], said);
    assert.equal(found!.rest, '', said);
  }
  for (const [said, value, name] of CODES) {
    const found = secretIn(said);
    assert.deepEqual(found?.secrets.map((secret) => [secret.value, nameSecret(secret)]), [[value, name]], said);
    assert.equal(found!.rest, '', said);
  }
});

test('talking about passwords is not giving one', () => {
  const nothing = [
    'he olvidado la contraseña', 'no me acuerdo de la contraseña del wifi', 'cambia la contraseña del wifi', 'cambia la contraseña del wifi por la noche', 'tengo que cambiar la contraseña de Netflix antes de 2027',
    'recuérdame cambiar el pin', 'recuérdame cambiar el pin mañana', 'recuérdame cambiar el pin el 15 de marzo de 2027', 'recuérdame cambiar el pin a las 17:30', 'recuérdame cambiar el pin en 100 días',
    '¿cuál es la contraseña de Netflix?', 'dime la contraseña del wifi', 'genera una contraseña para Netflix', 'apunta una contraseña de Netflix con el usuario ane', 'necesito una contraseña para el banco', 'abre mi gestor de contraseñas', 'contraseña',
    'la contraseña del wifi es muy larga', 'la contraseña de netflix es la misma que la de amazon', 'la contraseña es de 8 caracteres', 'la contraseña de netflix la cambié en 2024', 'la contraseña de netflix caduca el 3 de marzo', 'la contraseña del iphone15 no me va', 'restablece la contraseña de office365',
    'el código postal de Arrasate es 20500', 'el código de descuento es NAVIDAD20', 'el código de seguimiento es ES123456789', 'el código de la práctica no compila', 'la clave del éxito es trabajar', 'las palabras clave son agenda2030 y clima',
    'la de Netflix es muy buena', 'la de 20 es para Ane', 'la de steam es 20€', 'la de mañana es a las 18h', 'le he vendido una de 20 a Ane y me debe 10', 'el partido contra el Eibar es el 3', 'el pin de solapa es bonito', 'la suscripción al game pass es 12,99', 'Netflix son 12,99€ al mes',
    'escribe a ane@example.com sobre la práctica3', 'manda un correo a ane@example.com y dile que mañana no voy', 'apunta la matrícula 1234ABC', 'apunta pilas AA23A', 'el vuelo es el VY1234', 'mira en amazon iphone15', 'llama a mamá al 600112233', 'recuérdame cambiar la contraseña del wifi y compra pilas AA23A', 'apunta leche', '',
  ];
  for (const said of nothing) assert.equal(secretIn(said), null, said);
});

test('in the middle of many things, only the secret goes and the rest stays as he said it', () => {
  const mixed: Array<[string, string[], string]> = [
    ['he vendido dos de 20 a javi y apunta que la de Netflix es perro123, y leche', ['perro123'], 'he vendido dos de 20 a javi, apunta leche'],
    ['recuérdame pagar la luz y apunta que la contraseña del wifi es casa1234 y compra leche', ['casa1234'], 'recuérdame pagar la luz, compra leche'],
    ['la contraseña de netflix es perro123 mañana tengo dentista', ['perro123'], 'mañana tengo dentista'],
    ['He comido lentejas. La contraseña de netflix es perro123. Mañana tengo dentista.', ['perro123'], 'He comido lentejas. Mañana tengo dentista.'],
    ['la contraseña del wifi es casa1234 por si se me olvida y apunta leche', ['casa1234'], 'apunta leche'],
    ['la contraseña de netflix es perro123, la de spotify gato456 y la de amazon pato789', ['perro123', 'gato456', 'pato789'], ''],
    ['el pin del móvil es 4821 y el de la tarjeta 9021', ['4821', '9021'], ''],
    ['a ver elen que le he vendido una de 20 a ane ah y la contraseña de la uni es Uni2026 y mañana tengo dentista a las 11 y dile a iker que no voy', ['Uni2026'], 'a ver elen que le he vendido una de 20 a ane, mañana tengo dentista a las 11 y dile a iker que no voy'],
  ];
  for (const [said, values, rest] of mixed) {
    const found = secretIn(said)!;
    assert.deepEqual(found.secrets.map(({ value }) => value), values, said);
    assert.equal(found.rest, rest, said);
  }
  assert.equal(secretIn(mixed[0]![0])!.covered, `he vendido dos de 20 a javi y apunta que la de Netflix es ${DOTS}, y leche`);
});

test('with dots in its place the same is understood, and nothing of the value is left', () => {
  for (const said of [...GIVEN.map(([said]) => said), ...CODES.map(([said]) => said), 'la de netflix es perro123 y la de spotify es gato456 y compra leche']) {
    const found = secretIn(said)!;
    const again = secretIn(found.covered)!;
    for (const { value } of found.secrets) assert.ok(!found.covered.includes(value) && !found.rest.includes(value), said);
    assert.deepEqual(again.secrets, found.secrets.map((secret) => ({ ...secret, value: DOTS })), said);
    assert.equal(again.rest, found.rest, said);
  }
});

test('with the card open, a loose word is the password; an answer or something else is not', () => {
  for (const [said, value] of [['perro123', 'perro123'], ['es perro123', 'perro123'], ['Perro', 'Perro'], ['pon perro 123', 'perro 123'], ['la contraseña es gato', 'gato'], ['es el 4321', '4321'], ['para netflix es perro123', 'perro123'], ['vale, pues ponle Gato_77', 'Gato_77'], ['¿vale con perro123?', 'perro123'], ['ane@example.com / perro', 'perro']]) assert.equal(secretIn(said!, true)?.secrets[0]!.value, value, said);
  for (const said of ['vale', 'gracias', 'guárdala', 'mañana', 'Spotify', 'de Spotify', 'el usuario es ane', '¿y ahora qué?', 'qué tengo hoy', 'apunta leche', 'genera una', 'a las 20:30', 'ane@example.com', 'para ane@example.com', 'la de siempre', 'que sea larga', 'el lunes', 'apunta 20 euros de gasolina']) assert.equal(secretIn(said, true), null, said);
  assert.equal(secretIn('perro123 y apunta leche', true)!.rest, 'apunta leche');
  assert.equal(secretIn('perro123'), null, 'without the card it can be anything');
});

test('what he writes with the card open goes in that card, and only what it is about is kept', () => {
  const card = { kind: 'secret' as const, id: 'tarjeta', what: 'PIN' as const, service: 'Móvil' };
  const asked = (extra = {}): Turn[] => [{ id: 'a', at: '2026-12-22T13:00:00Z', channel: 'web', role: 'helen', text: 'Escríbelo aquí.', cards: [{ ...card, ...extra }] }];
  const now = new Date('2026-12-22T13:10:00Z');
  const { open, kept, secrets } = secretSaid('4321', asked(), now)!;
  assert.deepEqual([open, kept, secrets], ['tarjeta', 'Un PIN de Móvil', [{ what: 'PIN', value: '4321', service: 'Móvil', user: undefined }]]);
  // Saved already, too long ago, or about something else.
  assert.equal(secretSaid('4321', asked({ saved: true }), now), null);
  assert.equal(secretSaid('4321', asked(), new Date('2026-12-22T14:00:00Z')), null);
  assert.deepEqual(secretSaid('la de Netflix es perro123', asked(), now), { secrets: [{ what: 'contraseña', value: 'perro123', service: 'Netflix' }], rest: '', covered: `la de Netflix es ${DOTS}`, kept: 'Una contraseña de Netflix' });
  assert.equal(secretSaid('la contraseña de netflix es perro123, la de spotify gato456', [], now)!.kept, 'Una contraseña de Netflix y una contraseña de Spotify');
  assert.equal(secretSaid('la de Netflix es perro123, y apunta leche', [], now)!.kept, `la de Netflix es ${DOTS}, y apunta leche`);
});
