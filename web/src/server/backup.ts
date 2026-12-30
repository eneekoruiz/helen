/**
 * His data out of here, whole and readable (the export he can download), and the copies she keeps by herself.
 *
 * The copies live in the `backup` document, next to what they copy: they save him from a deletion or a document gone
 * wrong, not from losing the database. The downloaded export is the copy that lives outside. See docs/COPIAS.md.
 */
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { contents } from './cipher.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { docId } from './docs.ts';
import { HIDDEN } from './lists.ts';
import { blind, MOST } from './meantime.ts';
import type { JournalEntry, Raw } from './recordatorios.ts';
import { DAY } from './time.ts';
import { ToolError, type DocName, type Docs } from './tool.ts';

/**
 * Every hidden document but the ones that hold credentials or sessions: those never leave, not even in his own
 * export, so the file is safe to keep wherever he keeps his papers. `whatsapp` is the retired link's old
 * document: nothing reads or writes it now, but his copy keeps it whole.
 */
export const EXPORT_DOCS = [
  'chat', 'memory', 'meals', 'diet', 'pc', 'nudges', 'contacts', 'people', 'errands', 'watches', 'money', 'lives',
  'nudgeprefs', 'logs', 'places', 'spots', 'intents', 'study', 'settings', 'inbox', 'threads', 'cleanup', 'whatsapp',
  'history', 'signups', 'team', 'grades', 'quiz', 'trips', 'details', 'house', 'lessons', 'failures', 'suggestions',
  'switches', 'equipo', 'cuerpo', 'profesor', 'iniciativa', 'hogar', 'altavoz', 'permisos', 'ideas', 'ideasb', 'ideasc', 'supervisor', 'apple', 'agent', 'agentjobs', 'financerequests', 'galleryreviews', 'homedevices', 'approvals', 'orders', 'terminal', 'interventions', 'reglas', 'cuentasverificadas', 'duolingo', 'bunker', 'later',
] as const satisfies readonly DocName[];

/** What stays out of the export, and why. It travels inside the file, so whoever opens it knows what is missing. */
export const EXCLUDED = [
  { name: 'access', why: 'Sesiones abiertas y quién puede entrar: son credenciales, no datos tuyos.' },
  { name: 'devices', why: 'Claves de tus ordenadores y aparatos conectados: son credenciales.' },
  { name: 'identity', why: 'La huella de tu contraseña de Helen y tu sesión de Recordatorios: son credenciales.' },
  { name: 'meantime', why: 'Los cambios que esperan a que Recordatorios conteste: ya están puestos en «tasks».' },
  { name: 'meross', why: 'La sesión de tu cuenta de Meross: con ella se encienden tus aparatos.' },
  { name: 'google', why: 'Tokens de Google: con ellos se entra en tu correo y tu Drive.' },
  { name: 'vault', why: 'La llave de tu gestor de contraseñas.' },
  { name: 'backup', why: 'Las copias automáticas: esta exportación ya es una copia, y meterlas dentro la haría crecer sin fin.' },
  { name: 'helen_keys', why: 'La llave con la que se cifran los documentos.' },
  { name: 'user_preferences_*', why: 'Las filas ocultas de Recordatorios: lo que valía de ellas va descifrado en «documents».' },
] as const satisfies ReadonlyArray<{ name: string; why: string }>;

const JOURNAL_LIMIT = 5000;
/** A copy bigger than this is not kept: the document would weigh on every sync. He can still download the export. */
const MAX_BYTES = 3 * 1024 * 1024;
const KEEP = 3;

export interface ExportFile {
  format: 'helen-export';
  version: 1;
  exportedAt: string;
  excluded: ReadonlyArray<{ name: string; why: string }>;
  /** The hidden documents, decrypted, by name. Only the ones that exist. */
  documents: Partial<Record<DocName, Record<string, unknown>>>;
  recordatorios: {
    tasks: Raw[];
    /** His lists. The hidden `user_preferences_*` rows are not here: see `documents`. */
    lists: Raw[];
    sections: Raw[];
    cycles: Raw[];
    preferences: Record<string, unknown>;
  };
  journal: JournalEntry[];
  /** There was more journal than fits: only the latest entries are here. */
  journalTruncated?: true;
}

const SUSPECT = /token|secret|password|passwd|api[_-]?key|credential/i;
/** Preferences as they are, minus anything whose name smells of a credential, however deep it sits. */
function cleanPrefs(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cleanPrefs);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !SUSPECT.test(key)).map(([key, item]) => [key, cleanPrefs(item)]));
}

const rows = (map: Map<string, Raw>): Raw[] => [...map.values()].map((row) => structuredClone(row));

/** Everything of his that can leave, decrypted and without credentials. */
export async function exportAll(ctx: Context): Promise<ExportFile> {
  const { data } = ctx.store;
  const documents: ExportFile['documents'] = {};
  for (const name of EXPORT_DOCS) {
    const doc = contents(data, docId(name));
    if (doc) documents[name] = structuredClone(doc);
  }
  const journal = await ctx.store.journal.search({ limit: JOURNAL_LIMIT });
  return {
    format: 'helen-export',
    version: 1,
    exportedAt: ctx.now.toISOString(),
    excluded: EXCLUDED,
    documents,
    recordatorios: {
      tasks: rows(data.tasks),
      lists: rows(data.lists).filter(({ id }) => !id.startsWith(HIDDEN)),
      sections: rows(data.sections),
      cycles: rows(data.cycles),
      preferences: cleanPrefs(data.preferences) as Record<string, unknown>,
    },
    journal,
    ...(journal.length >= JOURNAL_LIMIT ? { journalTruncated: true as const } : {}),
  };
}

// ---------------------------------------------------------------- the copies she keeps

export interface BackupMeta {
  id: string;
  at: string;
  /** Compressed size, in bytes. */
  bytes: number;
  why: 'auto' | 'manual';
  /** Made while his tasks could not be seen: only what is hers. */
  partial?: true;
}
interface Stored extends BackupMeta {
  /** The whole export, deflated and in base64, as the cipher keeps documents. */
  data: string;
}
export interface BackupDoc {
  /** The newest first, at most three. Before them, the one made while his tasks could not be seen: it takes the place of none. */
  list: Stored[];
}
export const NO_BACKUP: BackupDoc = { list: [] };

const stored = (docs: Docs): Stored[] =>
  (docs.read('backup', NO_BACKUP).list ?? []).filter((one) => one && typeof one.id === 'string' && typeof one.at === 'string' && typeof one.data === 'string');

/** The copies there are, without what they hold. */
export const readBackups = (docs: Docs): BackupMeta[] => stored(docs).map(({ id, at, bytes, why, partial }) => ({ id, at, bytes: bytes ?? 0, why: why === 'manual' ? 'manual' : 'auto', ...(partial ? { partial } : {}) }));

/** A copy of now. The oldest goes when there are already three. */
export async function makeBackup(ctx: Context, why: 'auto' | 'manual'): Promise<BackupMeta> {
  const packed = deflateRawSync(JSON.stringify(await exportAll(ctx)));
  if (packed.length > MAX_BYTES)
    throw new ToolError(
      `Tus datos ya pesan demasiado para guardar la copia aquí (${Math.round(packed.length / 1024 / 1024)} MB comprimidos). Descarga la exportación completa y guárdala fuera.`,
    );
  const copy: Stored = { id: newId(), at: ctx.now.toISOString(), bytes: packed.length, why, ...(blind(ctx) ? { partial: true } : {}), data: packed.toString('base64') };
  await ctx.docs.update(
    'backup',
    NO_BACKUP,
    (doc) => {
      const whole = (doc.list ?? []).filter(({ partial }) => !partial);
      return { list: copy.partial ? [copy, ...whole] : [copy, ...whole].slice(0, KEEP) };
    },
    true,
  );
  const { data: _data, ...meta } = copy;
  return meta;
}

/**
 * Puts a copy back: its documents, its tasks and its lists. What is newer than the copy and is not in it stays:
 * restoring never deletes. Sections, cycles, preferences and the journal cannot be written from here, so they are
 * in the export but not in the restore (docs/COPIAS.md).
 */
export async function restoreBackup(ctx: Context, id: string): Promise<{ documents: number; tasks: number; lists: number }> {
  const copy = stored(ctx.docs).find((one) => one.id === id);
  if (!copy) throw new ToolError('Esa copia ya no está. Mira las que hay y elige otra.');
  let file: ExportFile;
  try {
    file = JSON.parse(inflateRawSync(Buffer.from(copy.data, 'base64')).toString()) as ExportFile;
  } catch {
    throw new ToolError('Esa copia no se puede leer. Prueba con otra o descarga la exportación.');
  }
  return restoreExport(ctx, file);
}

/** Puts an export back, with the same care as a copy: nothing newer is deleted, secrets are never touched. */
export async function restoreExport(ctx: Context, file: ExportFile): Promise<{ documents: number; tasks: number; lists: number }> {
  // The ones from before she was called Helen say «ellen».
  if (!/^(?:helen|ellen)-export$/.test(String(file?.format)) || !file.documents || !file.recordatorios) throw new ToolError('Esa copia no es una exportación de Helen y no la he tocado.');

  // Rows that were already deleted when the copy was made are not written: they would delete what came after.
  const alive = (list: Raw[] | undefined): Raw[] => (list ?? []).filter((row) => row && typeof row.id === 'string' && !row.deleted_at);
  const tasks = alive(file.recordatorios.tasks);
  const lists = alive(file.recordatorios.lists).filter(({ id: rowId }) => !rowId.startsWith(HIDDEN));
  // Everything or nothing: they do not fit in what waits for his app.
  if (ctx.store.away && ctx.store.away.waiting + tasks.length + lists.length > MOST) throw new ToolError('Recordatorios no contesta, y esa copia lleva también tus tareas. No he tocado nada: restáurala cuando vuelva.');

  let documents = 0;
  for (const name of EXPORT_DOCS) {
    const doc = file.documents[name];
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) continue;
    await ctx.docs.update(name, {}, () => structuredClone(doc), true);
    documents += 1;
  }
  // In pieces, so one push does not carry his whole account. `write` stamps version and date, so what comes back wins.
  const put = async (kind: 'tasks' | 'lists', list: Raw[]): Promise<void> => {
    for (let from = 0; from < list.length; from += 200) {
      const piece = list.slice(from, from + 200);
      await ctx.store.write((data) => ({ [kind]: piece.map((row) => ({ ...data[kind].get(row.id), ...structuredClone(row), deleted_at: null })) }));
    }
  };
  await put('lists', lists);
  await put('tasks', tasks);
  return { documents, tasks: tasks.length, lists: lists.length };
}

/** The daily copy, when the last one is a day old or there is none. False when it was not due. */
export async function backupBeat(ctx: Context): Promise<boolean> {
  // One without his tasks is only good while they cannot be seen.
  const last = readBackups(ctx.docs).find(({ partial }) => blind(ctx) || !partial);
  if (last && ctx.now.getTime() - Date.parse(last.at) < DAY) return false;
  await makeBackup(ctx, 'auto');
  return true;
}
