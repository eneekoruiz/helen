/**
 * The name of a site as both sides write it before its print: Helen and his password manager (`src/services/helen.ts`
 * there) have to give the same. A change here is a change there, with the same examples in both tests.
 */
export const canonical = (name: string): string =>
  name
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** What a name or an address goes by: all of it and, for a domain, also its own word («figma» of accounts.figma.com). */
export function accountKeys(text: string): string[] {
  const host = /^(?:https?:\/\/)?(?:[^\s/@]*@)?((?:[\p{L}\p{N}-]+\.)+\p{L}{2,})(?:[:/?#]\S*)?$/iu.exec(text.trim())?.[1];
  if (!host) return [canonical(text)].filter(Boolean);
  const parts = host.split('.');
  const second = parts.length > 2 && /^(?:com|co|net|org|gob|edu|ac)$/i.test(parts.at(-2)!);
  return [...new Set([canonical(host), canonical(parts.at(second ? -3 : -2)!)])].filter(Boolean);
}
