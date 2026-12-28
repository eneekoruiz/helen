/**
 * El relevo entre ordenadores: un paquete sin secretos en su carpeta privada de Drive
 * («Relevo tu Helen», en Materialismo > Taller), para estrenar un PC sin perder la
 * configuración ni el estado. El código vive en GitHub y los datos vivos en la nube;
 * esto es solo el buzón. Nunca lleva claves: la exportación ya las excluye (backup.ts).
 *
 * Desactivado hasta que Eneko configure la carpeta, en Ajustes o con
 * HELEN_RELEVO_FOLDER_ID. Sin carpeta o sin Google conectado no se sube nada.
 */
import { exportAll, restoreExport, type ExportFile } from './backup.ts';
import type { Context } from './context.ts';
import { env } from './env.ts';
import { find, get, open, put, FOLDER, type DriveFile } from './google/drive.ts';
import { FACTORY } from './settings.ts';
import { dayOf } from './time.ts';
import { NotConnected, ToolError, type Docs } from './tool.ts';

export interface RelevoState {
  /** Hay carpeta configurada (Ajustes o entorno). Sin esto, el relevo está apagado. */
  configured: boolean;
  /** De dónde sale la carpeta: el entorno manda sobre Ajustes. */
  source?: 'entorno' | 'ajustes';
  folderId?: string;
  /** Google conectado: sin él no se puede subir ni bajar paquetes. */
  drive: boolean;
}

export interface RelevoPackage {
  id: string;
  name: string;
  at: string;
  bytes: number;
}

interface PackageFile {
  format: 'helen-relevo';
  version: 1;
  createdAt: string;
  /** Nota de puesta en marcha para el ordenador nuevo. */
  note: string;
  export: ExportFile;
}

const NOTE =
  'Relevo de Helen: configuración y estado sin secretos. En el ordenador nuevo, conecta Google, ' +
  'configura esta misma carpeta en Control > Copias y exportación > Relevo entre ordenadores y ' +
  'restaura este paquete. Las claves nunca van aquí: se ponen a mano o desde tu gestor.';

const cleanId = (value: unknown): string | undefined =>
  typeof value === 'string' && /^[\w-]{10,}$/.test(value.trim()) ? value.trim() : undefined;

/** La carpeta configurada: primero el entorno, después Ajustes. Sin ninguna, apagado. */
export function relevoFolder(docs: Docs): { id: string; source: 'entorno' | 'ajustes' } | null {
  const fromEnv = cleanId(env.relevoFolderId);
  if (fromEnv) return { id: fromEnv, source: 'entorno' };
  const saved = cleanId(docs.read('settings', FACTORY).relevoFolderId);
  return saved ? { id: saved, source: 'ajustes' } : null;
}

export const relevoState = (ctx: Context): RelevoState => {
  const folder = relevoFolder(ctx.docs);
  return {
    configured: Boolean(folder),
    ...(folder ? { source: folder.source, folderId: folder.id } : {}),
    drive: ctx.google === 'connected' && !ctx.demo,
  };
};

/** Guarda (o quita, con '') la carpeta de relevo en Ajustes. Solo el ID, nunca un secreto. */
export async function setRelevoFolder(docs: Docs, folderId: string): Promise<void> {
  const id = folderId.trim() ? cleanId(folderId) : undefined;
  if (folderId.trim() && !id) throw new ToolError('Eso no parece el ID de una carpeta de Drive. Está en la dirección de la carpeta, después de /folders/.');
  await docs.update('settings', FACTORY, (doc) => {
    const next = { ...doc };
    if (id) next.relevoFolderId = id;
    else delete next.relevoFolderId;
    return next;
  });
}

function ready(ctx: Context): string {
  const folder = relevoFolder(ctx.docs);
  if (!folder) throw new ToolError('El relevo está apagado: configura primero la carpeta «Relevo tu Helen» en Control, en Copias y exportación.');
  if (ctx.demo || ctx.google !== 'connected') throw new NotConnected('google', 'Google no está conectado, así que no puedo usar la carpeta de relevo de Drive.');
  return folder.id;
}

/** El paquete de ahora, sin secretos: la exportación de siempre más la nota de puesta en marcha. */
export async function relevoPackage(ctx: Context): Promise<PackageFile> {
  return { format: 'helen-relevo', version: 1, createdAt: ctx.now.toISOString(), note: NOTE, export: await exportAll(ctx) };
}

/** Sube el paquete a la carpeta de relevo y dice cómo se llama. */
export async function exportRelevo(ctx: Context): Promise<RelevoPackage> {
  const folderId = ready(ctx);
  const folder = await get(ctx.docs, folderId).catch(() => null);
  if (!folder || folder.trashed || folder.mimeType !== FOLDER)
    throw new ToolError('La carpeta de relevo configurada ya no existe o no es una carpeta. Revisa el ID en Control, en Copias y exportación.');
  const pack = await relevoPackage(ctx);
  const bytes = Buffer.from(JSON.stringify(pack, null, 2));
  const name = `relevo-helen-${dayOf(ctx.now, ctx.timeZone)}.json`;
  const saved = await put(ctx.docs, { name, mimeType: 'application/json', parents: [folderId] }, { bytes, type: 'application/json' });
  return { id: saved.id, name: saved.name, at: saved.modifiedTime, bytes: bytes.length };
}

const meta = (file: DriveFile): RelevoPackage => ({ id: file.id, name: file.name, at: file.modifiedTime, bytes: Number(file.size) || 0 });

/** Los paquetes que hay en la carpeta, el más nuevo primero. */
export async function listRelevo(ctx: Context): Promise<RelevoPackage[]> {
  const folderId = ready(ctx);
  const files = await find(ctx.docs, { folder: folderId, max: 50 });
  return files.filter((file) => /^relevo-helen-.*\.json$/i.test(file.name)).map(meta);
}

/**
 * Restaura un paquete de la carpeta. Solo con confirmación explícita de Eneko, y sin
 * sobrescribir secretos: la exportación no los lleva y la restauración no los toca.
 */
export async function importRelevo(ctx: Context, id: string, confirm: boolean): Promise<{ documents: number; tasks: number; lists: number }> {
  if (!confirm) throw new ToolError('Restaurar un relevo repone su configuración y estado encima de lo de ahora. Confírmalo para hacerlo.');
  const folderId = ready(ctx);
  const file = await get(ctx.docs, id).catch(() => null);
  if (!file || file.trashed || !file.parents?.includes(folderId) || !/^relevo-helen-.*\.json$/i.test(file.name))
    throw new ToolError('Ese paquete no está en tu carpeta de relevo. Mira los que hay y elige otro.');
  const part = await open(ctx.docs, file);
  let pack: PackageFile;
  try {
    pack = JSON.parse(('text' in part && part.text) || '') as PackageFile;
  } catch {
    throw new ToolError('Ese paquete de relevo no se puede leer. Prueba con otro.');
  }
  if (pack?.format !== 'helen-relevo' || !pack.export) throw new ToolError('Eso no es un paquete de relevo de Helen y no lo he tocado.');
  return restoreExport(ctx, pack.export);
}
