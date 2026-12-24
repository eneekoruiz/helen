/** Which version of the page he has open, and whether the server already has a newer one. */

const MINE = process.env.NEXT_PUBLIC_VERSION ?? '';
const TRIED = 'helen:version';
let newer = '';

/** Every answer of the server says its version. */
export function noticed(version: string | null): void {
  if (!version || version === MINE || version === newer) return;
  newer = version;
  window.dispatchEvent(new Event('helen:version'));
}

/** Not when it has already been tried: if the old page comes back all the same, it is better than going round and round. */
export function outdated(): boolean {
  try {
    return newer !== '' && sessionStorage.getItem(TRIED) !== newer;
  } catch {
    return false;
  }
}

export function update(): void {
  sessionStorage.setItem(TRIED, newer);
  window.location.reload();
}

/** A piece of the old version that the server no longer has. */
export const isStale = (error: Error): boolean => /loading (?:css )?chunk|dynamically imported module|importing a module script|ChunkLoadError/i.test(`${error.name} ${error.message}`);
