/** The address book a phone exports (vCard 2.1, 3.0 or 4.0). It is read here: photos, addresses and notes never leave the phone. */
import type { Person } from '../contract.ts';

const plain = (text: string): string => text.replace(/\\n/gi, ' ').replace(/\\([,;:\\])/g, '$1').replace(/\s+/g, ' ').trim();
/** "=C3=B1" is an ñ. */
const quoted = (text: string): string => new TextDecoder().decode(Uint8Array.from(text.replace(/=([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))), (char) => char.charCodeAt(0)));

export function readVcard(text: string): Person[] {
  const people: Person[] = [];
  let name = '';
  let company = '';
  let phones: string[] = [];
  let emails: string[] = [];
  // A long line goes on in the next one, which begins with a space.
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    let line = lines[i]!;
    const coded = /^[^:]*ENCODING=QUOTED-PRINTABLE/i.test(line);
    while (coded && line.endsWith('=') && i + 1 < lines.length) line = line.slice(0, -1) + lines[(i += 1)]!;
    const [, key = '', raw = ''] = /^(?:item\d+\.)?([a-z]+)[^:]*:(.*)$/i.exec(line) ?? [];
    const value = plain(coded ? quoted(raw) : raw);
    const field = key.toUpperCase();
    if (field === 'BEGIN') [name, company, phones, emails] = ['', '', [], []];
    else if (field === 'FN') name = value;
    else if (field === 'N') name ||= plain(value.split(';').slice(0, 2).reverse().join(' '));
    else if (field === 'ORG') company = plain(value.replace(/;/g, ' '));
    else if (field === 'TEL') phones.push(value.replace(/^tel:/i, ''));
    else if (field === 'EMAIL') emails.push(value);
    else if (field === 'END' && (name || company) && (phones.length || emails.length)) people.push({ name: name || company, ...(phones.length ? { phones } : {}), ...(emails.length ? { emails } : {}) });
  }
  return people;
}
