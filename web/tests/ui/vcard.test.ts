import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readVcard } from '../../src/lib/client/vcard.ts';

test('what an iPhone exports: photos skipped, folded lines joined, groups and escapes read', () => {
  const text = [
    'BEGIN:VCARD', 'VERSION:3.0', 'N:Etxebarria;Nerea;;;', 'FN:Nerea Etxebarria', 'ORG:EHU\\, Informática;',
    'item1.EMAIL;type=INTERNET;type=pref:nerea.etxebarria.con.un.correo.largo', ' @ehu.example', 'item1.X-ABLabel:trabajo',
    'TEL;type=CELL;type=VOICE;type=pref:+34 600 11 22 33', 'PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQSkZJRgABAQAAAQABAAD', '  AAAA==', 'END:VCARD',
    'BEGIN:VCARD', 'VERSION:3.0', 'N:;;;;', 'ORG:Taller Paco;', 'TEL:944 12 34 56', 'END:VCARD',
    'BEGIN:VCARD', 'VERSION:3.0', 'FN:Sin nada', 'END:VCARD',
  ].join('\r\n');
  assert.deepEqual(readVcard(text), [
    { name: 'Nerea Etxebarria', phones: ['+34 600 11 22 33'], emails: ['nerea.etxebarria.con.un.correo.largo@ehu.example'] },
    { name: 'Taller Paco', phones: ['944 12 34 56'] },
  ]);
});

test('what an old Android exports: quoted-printable in several lines, after a photo that ends in "="', () => {
  const text = ['BEGIN:VCARD', 'VERSION:2.1', 'PHOTO;ENCODING=BASE64;JPEG:AAAA=', 'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=4D=75=C3=B1=6F=7A;=49=C3=B1=61=6B=69;;;', 'FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=49=C3=B1=61=6B=69=20=', '=4D=75=C3=B1=6F=7A', 'TEL;CELL:600112233', 'END:VCARD'].join('\n');
  assert.deepEqual(readVcard(text), [{ name: 'Iñaki Muñoz', phones: ['600112233'] }]);
});
