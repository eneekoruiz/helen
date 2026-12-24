/** Tells the server what has broken here, so that it is written down. Never the same twice, and a few per visit. */
const told = new Set<string>();
const MOST = 5;
/** Not faults of hers: no connection, a request that was cancelled and noise of the browser. */
const NOISE = /abort|failed to fetch|load failed|networkerror|script error|resizeobserver|loading (?:css )?chunk|dynamically imported module|importing a module script/i;

export function reportError(kind: 'pantalla' | 'voz', error: unknown): void {
  const { name, message, stack } = error instanceof Error ? error : { name: '', message: String(error ?? ''), stack: undefined };
  const text = `${name} ${message}`.trim().slice(0, 300);
  if (!text || NOISE.test(text) || told.has(text) || told.size >= MOST) return;
  told.add(text);
  void fetch('/api/fallo', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, message: text, where: window.location.pathname, stack: stack?.slice(0, 1500) }) }).catch(() => undefined);
}
