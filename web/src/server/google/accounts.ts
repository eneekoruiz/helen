/** Several Google accounts of his. One is the main one, with his calendar and his Drive; from any of them he can read and send mail. */
import type { MailAccount } from '../../lib/contract.ts';
import { NO_CHAT } from '../docs.ts';
import { likeness } from '../tasks.ts';
import type { DocName, Docs } from '../tool.ts';
import { fold } from '../when.ts';
import { NO_GOOGLE, type GoogleAccount, type GoogleDoc } from './auth.ts';

/** The same documents with another of his accounts as the connected one: whoever uses them does not need to know that there are more. */
export function as(docs: Docs, email?: string): Docs {
  const others = docs.read('google', NO_GOOGLE).others ?? [];
  if (!email || !others.some((account) => account.email === email)) return docs;
  const its = (doc: GoogleDoc): GoogleDoc => doc.others?.find((account) => account.email === email) ?? NO_GOOGLE;
  return {
    read: <T extends object>(name: DocName, empty: T) => (name === 'google' ? (its(docs.read('google', NO_GOOGLE)) as T) : docs.read(name, empty)),
    update: <T extends object>(name: DocName, empty: T, change: (value: T) => T, quiet?: boolean) =>
      name === 'google'
        ? (docs.update('google', NO_GOOGLE, (doc) => ({ ...doc, others: doc.others?.map((account) => (account.email === email ? (change(account as T) as GoogleAccount) : account)) }), quiet) as unknown as Promise<T>)
        : docs.update(name, empty, change, quiet),
  };
}

const COLLEGE = /@(?:.+\.)?(?:ehu|upv|deusto|unav|mondragon|uoc|uned|ikasle|alumn\w*|estudiante\w*|student\w*)\b|\.edu\b|@uni/;
const guess = (email: string, first: boolean): string => (COLLEGE.test(email) ? 'universidad' : first ? 'personal' : email.split('@')[0]!.slice(0, 30));

/** The ones that work, the main one first. */
export function accounts(docs: Docs): MailAccount[] {
  const { others = [], ...main } = docs.read('google', NO_GOOGLE);
  return [main, ...others].filter(({ refresh }) => refresh).map(({ email = '', name, aliases }, i) => ({ email, name: name ?? guess(email, !i), main: !i, ...(aliases?.length ? { aliases } : {}) }));
}

/** Who sends from this address: an account, or the one that has it as another way of signing. */
export const ownerOf = (docs: Docs, from: string): MailAccount | undefined => accounts(docs).find(({ email, aliases }) => email === from || aliases?.includes(from));

/** "la de la uni", "mi cuenta secundaria", an address. Undefined when it is none of them. */
export function accountSaid(docs: Docs, said: string): { from: string; account: MailAccount } | undefined {
  const all = accounts(docs);
  const words = fold(said).replace(/\b(?:desde|con|mi|la|el|de|del|cuenta|correo|gmail)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const is = (account: MailAccount | undefined, from = account?.email) => (account && from ? { from, account } : undefined);
  for (const account of all) for (const from of [account.email, ...(account.aliases ?? [])]) if (words && (from === said.trim().toLowerCase() || fold(from).includes(words.replace(/ /g, '')))) return { from, account };
  const named = all.find(({ name }) => likeness(name, words) >= 0.95 || likeness(words, name) >= 0.95);
  if (named) return is(named);
  if (/\b(?:uni|universidad|facultad|facul|clase|ehu|upv|campus)\b/.test(words)) {
    for (const account of all) for (const from of [account.email, ...(account.aliases ?? [])]) if (COLLEGE.test(from)) return { from, account };
    return is(all.find(({ name }) => /uni|facul/.test(fold(name))));
  }
  if (!words || /\b(?:personal|normal|principal|siempre|mia|primera)\b/.test(words)) return is(all[0]);
  if (/\b(?:otra|segunda|secundaria)\b/.test(words)) {
    const rest = all.slice(1).filter(({ email }) => !COLLEGE.test(email));
    return is(rest.length === 1 ? rest[0] : all.length === 2 ? all[1] : undefined);
  }
  return undefined;
}

/** What he calls it, or that it is the one she uses when he does not say which. */
export async function changeAccount(docs: Docs, { email, name, main }: { email: string; name?: string; main?: boolean }): Promise<void> {
  await docs.update('google', NO_GOOGLE, ({ others = [], sent, ...first }) => {
    // What each one is called does not depend on which is the first.
    const all = [first as GoogleAccount, ...others].map((account, i) => ({ ...account, name: (account.email === email && name) || account.name || guess(account.email ?? '', !i) }));
    const chosen = main ? all.find((account) => account.email === email) : undefined;
    const [next, ...rest] = chosen ? [chosen, ...all.filter((account) => account !== chosen)] : all;
    return { ...next, sent, ...(rest.length ? { others: rest } : {}) };
  });
}

/** What he has said himself, as he would write it: "javi punto ruiz arroba gmail punto com". */
export function hisWords(docs: Docs, said = ''): string {
  const all = [...docs.read('chat', NO_CHAT).turns.filter(({ role }) => role === 'user').map(({ text }) => text), said].join(' ; ');
  return fold(all).replace(/\s*\barroba\b\s*/g, '@').replace(/\s*\bpunto\b\s*/g, '.').replace(/\s*\bguion bajo\b\s*/g, '_').replace(/\s*\bguion\b\s*/g, '-').replace(/\s+/g, '');
}
