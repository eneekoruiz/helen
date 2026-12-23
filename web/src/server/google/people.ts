/** Whose address it is, looked up where he has it: his mail, his Google contacts and, in a university or company account, its directory. */
import type { Found } from '../../lib/contract.ts';
import type { Docs } from '../tool.ts';
import { accounts, as } from './accounts.ts';
import { google, PEOPLE } from './auth.ts';
import { isAddress, search } from './gmail.ts';

/** "Javi Pérez <javi@x.es>" -> its two halves. */
export function person(value: string): { name: string; address: string } {
  const address = /<([^<>]+)>/.exec(value)?.[1] ?? /[^\s,;<>"]+@[^\s,;<>"]+/.exec(value)?.[0] ?? '';
  const name = value.replace(/<[^<>]*>/, '').replace(address, '').replace(/["']/g, '').trim();
  return { name: name || address, address: address.toLowerCase() };
}

/** Contacts, people he has written to and the directory. Each one may not be allowed or not be there: then nothing. */
async function listed(docs: Docs, words: string): Promise<Found[]> {
  const ask = (path: string, more = {}) => google(docs, `${PEOPLE}/${path}?${new URLSearchParams({ query: words, readMask: 'names,emailAddresses', pageSize: '10', ...more })}`).catch(() => ({}));
  const answers = await Promise.all([ask('people:searchContacts'), ask('otherContacts:search'), ask('people:searchDirectoryPeople', { sources: 'DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE' })]);
  return answers.flatMap((answer: any) => [...(answer.results ?? []).map((one: any) => one.person), ...(answer.people ?? [])]).flatMap((one: any) => (one?.emailAddresses ?? []).map(({ value }: any) => ({ name: String(one.names?.[0]?.displayName ?? value), to: String(value).toLowerCase() })));
}

async function written(docs: Docs, words: string): Promise<Found[]> {
  const term = words.replace(/["(){}]/g, ' ').trim();
  const threads = await search(docs, `from:(${term}) OR to:(${term})`, 10);
  return threads.flatMap(({ messages }) => messages.flatMap(({ from, to }) => `${from},${to}`.split(',').map(person))).map(({ name, address }) => ({ name, to: address }));
}

/** Everyone who may be that person in any of his accounts, without him. */
export async function findPerson(docs: Docs, words: string): Promise<Found[]> {
  const all = accounts(docs);
  const his = new Set(all.flatMap(({ email, aliases = [] }) => [email, ...aliases]));
  const found = await Promise.all(
    all.map(async ({ email, name }) => {
      const its = as(docs, email);
      const people = (await Promise.all([listed(its, words), written(its, words).catch(() => [])])).flat();
      return people.map((one) => ({ ...one, ...(all.length > 1 ? { note: name } : {}) }));
    }),
  );
  return found.flat().filter(({ to }) => isAddress(to) && !his.has(to) && !/no-?reply/.test(to));
}
