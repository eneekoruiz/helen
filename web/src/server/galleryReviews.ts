/**
 * Delegación Smart Gallery (`gallery:review`): Helen/Muse encarga una pasada
 * mensual de cribado completo de las fotos nuevas. Hay dos vías:
 *
 * - `drive` (la principal, porque el PC puede estar apagado y el iPhone
 *   emparejado no da acceso a su galería): las fotos nuevas se sincronizan
 *   desde el iPhone a la carpeta privada de Drive
 *   «Espiritualismo/Galería/Entrada - cribado fotos» y Helen/Muse criba desde Drive sin
 *   depender del PC. Cuando el PC despierte, la Helen local / Smart Gallery
 *   reconcilia el resultado en local (`POST .../reconcile`).
 * - `pc` (cuando el PC está despierto): el agente local abre Smart Gallery en
 *   su navegador local y criba allí mismo.
 *
 * En ambas vías el cribado es el mismo:
 * ejecuta los algoritmos, verifica que cada foto nueva está en la carpeta que
 * debe y pertenece a la persona que debe (agrupación facial existente), aplica
 * solo las correcciones de confianza alta dejando registro reversible de cada
 * cambio, y devuelve un informe JSON. Lo dudoso va a una cola para que Eneko
 * decida. Nada se borra sin su OK: ningún endpoint de esta delegación borra
 * fotos; el informe solo propone limpiezas.
 *
 * El informe solo lleva conteos, clasificaciones, correcciones y dudosas con
 * referencias relativas y hashes. Nunca fotos adjuntas, nunca rutas absolutas
 * ni URLs: el esquema del informe es estricto y rechaza campos extra, rutas
 * absolutas y enlaces. Que el agente suba imágenes nuevas a Drive desde fuera
 * es una opción del encargo (`driveUpload`), desactivada por defecto; mover
 * fotos dentro de Drive durante el cribado es una corrección registrada y
 * reversible, no una subida. Si `driveUpload` está desactivado, un informe
 * que diga haber subido imágenes se rechaza.
 */
import { z } from 'zod';
import { capError } from './capabilities.ts';
import { newId } from './crypto.ts';
import type { Docs } from './tool.ts';

export type GalleryReviewStatus = 'pendiente' | 'en_curso' | 'hecho' | 'error';
/** `drive`: cribado desde Drive sin PC (vía principal). `pc`: Smart Gallery local con el PC despierto. */
export type GalleryVia = 'drive' | 'pc';
/** Tras un cribado por Drive, el PC reconcilia en local cuando despierte. */
export type GalleryReconciliation = 'pendiente' | 'hecha' | 'no_aplica';

/** Carpetas lógicas de Drive propuestas para la vía principal (privadas, sin compartir). */
export const GALLERY_ENTRADA_FOLDER = 'Espiritualismo/Galería/Entrada - cribado fotos';
/** Misma carpeta por ahora: es la única creada; lo cribado y las dudosas se referencian ahí. */
export const GALLERY_CRIBADO_FOLDER = GALLERY_ENTRADA_FOLDER;

/** Una foto sin enseñarla: hash y, como mucho, ruta relativa a la galería. */
export interface GalleryRef {
  hash: string;
  relativePath?: string;
  bytes?: number;
}

export type GalleryCorrectionAction = 'mover_carpeta' | 'reasignar_persona' | 'etiquetar';

export interface GalleryCorrection {
  action: GalleryCorrectionAction;
  ref: GalleryRef;
  /** Carpeta relativa o persona de la que sale. */
  from: string;
  /** Carpeta relativa o persona a la que va. */
  to: string;
  /** Confianza del algoritmo, 0-1. Solo se aplica si llega al umbral del encargo. */
  confidence: number;
  /** Toda corrección automática tiene que poder deshacerse; lo impone el servidor. */
  reversible: true;
  appliedAt?: string;
}

export interface GalleryDoubtful {
  ref: GalleryRef;
  reason: string;
  suggestedFolder?: string;
  suggestedPerson?: string;
  confidence?: number;
}

export interface GalleryProposal {
  kind: 'duplicadas' | 'rafagas' | 'capturas' | 'videos_grandes' | 'borrosas' | 'otro';
  title: string;
  detail?: string;
  files: number;
  recoverableBytes: number;
  sampleRefs?: GalleryRef[];
  /** Una propuesta nunca se ejecuta sola: lo impone el servidor. */
  requiresApproval: true;
}

export interface GalleryReport {
  summary?: string;
  generatedAt?: string;
  /** Fotos nuevas desde la última pasada y cómo quedaron clasificadas. */
  newPhotos: { count: number; since?: string; classified: number; unclassified?: number };
  /** Clasificación resultante: carpeta o persona y cuántas fotos. */
  classifications: Array<{ label: string; count: number }>;
  totals: { photos: number; videos?: number; screenshots?: number; totalBytes?: number };
  duplicates: { groups: number; files: number; recoverableBytes: number; examples?: GalleryRef[] };
  bursts: { groups: number; photos: number; recoverableBytes?: number; examples?: GalleryRef[] };
  recoverableBytes: number;
  /** Correcciones ya aplicadas por el agente local (solo confianza alta). */
  corrections: GalleryCorrection[];
  /** Total real si la lista viene recortada; si falta, es `corrections.length`. */
  correctionsTotal?: number;
  /** Cola de dudosas para que Eneko decida. Sin fotos: refs relativas/hashes. */
  doubtful: GalleryDoubtful[];
  doubtfulTotal?: number;
  proposals: GalleryProposal[];
  /** Solo puede decir que subió algo si el encargo traía `driveUpload: true`. */
  drive?: { enabled: boolean; uploaded: number };
}

export interface GalleryReview {
  id: string;
  /** Mes del encargo, `YYYY-MM`. */
  month: string;
  status: GalleryReviewStatus;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  note?: string;
  via: GalleryVia;
  /** Carpeta de Drive donde la sincronización deja las fotos nuevas (vía `drive`). */
  entradaFolder: string;
  /** Carpeta de Drive donde queda lo ya cribado / en cola de dudosas (vía `drive`). */
  cribadoFolder: string;
  reconciliacion: GalleryReconciliation;
  reconciledAt?: string;
  reconciledBy?: string;
  /** Subir imágenes nuevas a Drive desde fuera: desactivado salvo que Eneko lo pida. */
  driveUpload: boolean;
  /** Confianza mínima para corregir sin preguntar (0,8-0,99; 0,9 por defecto). */
  confidenceThreshold: number;
  idempotencyKey: string;
  reminderId?: string;
  claimedBy?: string;
  claimedAt?: string;
  leaseUntil?: string;
  attempts: number;
  report?: GalleryReport;
  reportKey?: string;
  completedAt?: string;
  error?: string;
  failedAt?: string;
}

export interface GalleryReviewsDoc {
  reviews: GalleryReview[];
}
export const NO_GALLERY_REVIEWS: GalleryReviewsDoc = { reviews: [] };
const KEEP = 120;

export const readReviews = (docs: Docs): GalleryReview[] => docs.read('galleryreviews', NO_GALLERY_REVIEWS).reviews ?? [];
export const newReviewId = (): string => `gal_${newId()}`;

/** Crea el encargo o devuelve el que ya existía con esa clave de idempotencia. */
export async function createReview(
  docs: Docs,
  review: GalleryReview,
): Promise<{ review: GalleryReview; created: boolean }> {
  let result: { review: GalleryReview; created: boolean } = { review, created: true };
  await docs.update('galleryreviews', NO_GALLERY_REVIEWS, (current) => {
    const reviews = current.reviews ?? [];
    const before = reviews.find((one) => one.idempotencyKey === review.idempotencyKey);
    if (before) {
      result = { review: before, created: false };
      return current;
    }
    result = { review, created: true };
    return { reviews: [...reviews, review].slice(-KEEP) };
  });
  return result;
}

async function patchReview(
  docs: Docs,
  id: string,
  now: Date,
  change: (review: GalleryReview) => GalleryReview,
): Promise<GalleryReview> {
  let found: GalleryReview | null = null;
  await docs.update('galleryreviews', NO_GALLERY_REVIEWS, (current) => ({
    reviews: (current.reviews ?? []).map((one) => {
      if (one.id !== id) return one;
      found = { ...change(one), updatedAt: now.toISOString() };
      return found;
    }),
  }));
  if (!found) throw capError(404, 'review_not_found', 'Ese encargo de Smart Gallery no existe.');
  return found;
}

export const readReview = (docs: Docs, id: string): GalleryReview | undefined =>
  readReviews(docs).find((one) => one.id === id);

/**
 * El agente local reclama el encargo con lease, como en la cola de trabajos:
 * reclamar el tuyo renueva el lease; el lease vivo de otro da conflicto. Un
 * encargo en `error` se puede volver a reclamar (reintento).
 */
export async function claimReview(
  docs: Docs,
  id: string,
  worker: string,
  leaseMinutes: number,
  now: Date,
): Promise<GalleryReview> {
  const review = readReview(docs, id);
  if (!review) throw capError(404, 'review_not_found', 'Ese encargo de Smart Gallery no existe.');
  if (review.status === 'hecho')
    throw capError(409, 'review_conflict', 'Ese encargo ya está hecho.', { status: review.status });
  if (
    review.status === 'en_curso' &&
    review.claimedBy !== worker &&
    review.leaseUntil &&
    Date.parse(review.leaseUntil) > now.getTime()
  )
    throw capError(409, 'review_conflict', 'Ese encargo lo tiene reclamado otro agente y su lease sigue vivo.', {
      claimedBy: review.claimedBy,
      leaseUntil: review.leaseUntil,
    });
  const leaseUntil = new Date(now.getTime() + Math.min(480, Math.max(1, leaseMinutes)) * 60_000).toISOString();
  return patchReview(docs, id, now, (current) => {
    const mine = current.status === 'en_curso' && current.claimedBy === worker;
    return {
      ...current,
      status: 'en_curso',
      claimedBy: worker,
      claimedAt: mine ? current.claimedAt : now.toISOString(),
      leaseUntil,
      attempts: mine ? current.attempts : current.attempts + 1,
      error: undefined,
      failedAt: undefined,
    };
  });
}

/**
 * Cierra el encargo con el informe. Solo quien lo reclamó; reenviar con la
 * misma clave de idempotencia devuelve el mismo encargo sin tocarlo. Las
 * correcciones por debajo del umbral y las subidas a Drive no autorizadas se
 * rechazan enteras: el informe no puede colar lo que el encargo no permite.
 */
export async function completeReview(
  docs: Docs,
  id: string,
  worker: string,
  report: GalleryReport,
  reportKey: string | undefined,
  now: Date,
): Promise<{ review: GalleryReview; idempotent: boolean }> {
  const review = readReview(docs, id);
  if (!review) throw capError(404, 'review_not_found', 'Ese encargo de Smart Gallery no existe.');
  if (review.status === 'hecho') {
    if (reportKey && review.reportKey === reportKey) return { review, idempotent: true };
    throw capError(409, 'review_conflict', 'Ese encargo ya está hecho.', { status: review.status });
  }
  if (review.status !== 'en_curso')
    throw capError(409, 'review_conflict', 'Reclama el encargo antes de devolver el informe.', {
      status: review.status,
    });
  if (review.claimedBy !== worker)
    throw capError(409, 'review_conflict', 'Ese encargo lo tiene reclamado otro agente; reclámalo tú si su lease caducó.', {
      claimedBy: review.claimedBy,
      leaseUntil: review.leaseUntil,
    });
  const low = report.corrections.filter((one) => one.confidence < review.confidenceThreshold);
  if (low.length)
    throw capError(
      400,
      'validation_failed',
      `${low.length} correcciones están por debajo del umbral de confianza ${review.confidenceThreshold}: no se aplican solas, van a la cola de dudosas para Eneko.`,
    );
  if (!review.driveUpload && (report.drive?.uploaded ?? 0) > 0)
    throw capError(
      400,
      'validation_failed',
      'Este encargo no autoriza pasar imágenes a Drive (driveUpload desactivado) y el informe dice haber subido imágenes.',
    );
  const done = await patchReview(docs, id, now, (current) => ({
    ...current,
    status: 'hecho',
    reconciliacion: current.via === 'drive' ? 'pendiente' : 'no_aplica',
    report,
    ...(reportKey ? { reportKey } : {}),
    completedAt: now.toISOString(),
    leaseUntil: undefined,
    error: undefined,
    failedAt: undefined,
  }));
  return { review: done, idempotent: false };
}

/**
 * La Helen local / Smart Gallery confirma que ya reconcilió en el PC un
 * cribado hecho por Drive. Idempotente: reconciliar dos veces es lo mismo.
 */
export async function reconcileReview(
  docs: Docs,
  id: string,
  worker: string,
  now: Date,
): Promise<{ review: GalleryReview; idempotent: boolean }> {
  const review = readReview(docs, id);
  if (!review) throw capError(404, 'review_not_found', 'Ese encargo de Smart Gallery no existe.');
  if (review.reconciliacion === 'hecha') return { review, idempotent: true };
  if (review.status !== 'hecho' || review.reconciliacion !== 'pendiente')
    throw capError(409, 'review_conflict', 'Solo se reconcilia un encargo hecho por Drive y pendiente de reconciliar.', {
      status: review.status,
      reconciliacion: review.reconciliacion,
    });
  const done = await patchReview(docs, id, now, (current) => ({
    ...current,
    reconciliacion: 'hecha',
    reconciledAt: now.toISOString(),
    reconciledBy: worker,
  }));
  return { review: done, idempotent: false };
}

/** Marca el encargo en error. Se puede volver a reclamar para reintentar. */
export async function failReview(
  docs: Docs,
  id: string,
  worker: string,
  error: string,
  now: Date,
): Promise<GalleryReview> {
  const review = readReview(docs, id);
  if (!review) throw capError(404, 'review_not_found', 'Ese encargo de Smart Gallery no existe.');
  if (review.status === 'hecho')
    throw capError(409, 'review_conflict', 'Ese encargo ya está hecho; no se puede marcar en error.');
  if (review.status !== 'en_curso' || review.claimedBy !== worker)
    throw capError(409, 'review_conflict', 'Solo quien reclamó el encargo puede marcarlo en error.', {
      status: review.status,
      claimedBy: review.claimedBy,
    });
  return patchReview(docs, id, now, (current) => ({
    ...current,
    status: 'error',
    error: error.slice(0, 500),
    failedAt: now.toISOString(),
    leaseUntil: undefined,
  }));
}

/** Lo que ve la Helen externa: el encargo y su informe, sin claves internas. */
export const reviewView = (review: GalleryReview) => ({
  id: review.id,
  month: review.month,
  status: review.status,
  createdAt: review.createdAt,
  updatedAt: review.updatedAt,
  createdBy: review.createdBy,
  ...(review.note ? { note: review.note } : {}),
  via: review.via,
  entradaFolder: review.entradaFolder,
  cribadoFolder: review.cribadoFolder,
  reconciliacion: review.reconciliacion,
  ...(review.reconciledAt ? { reconciledAt: review.reconciledAt } : {}),
  ...(review.reconciledBy ? { reconciledBy: review.reconciledBy } : {}),
  driveUpload: review.driveUpload,
  confidenceThreshold: review.confidenceThreshold,
  attempts: review.attempts,
  ...(review.claimedBy ? { claimedBy: review.claimedBy } : {}),
  ...(review.claimedAt ? { claimedAt: review.claimedAt } : {}),
  ...(review.leaseUntil ? { leaseUntil: review.leaseUntil } : {}),
  ...(review.completedAt ? { completedAt: review.completedAt } : {}),
  ...(review.error ? { error: review.error } : {}),
  ...(review.failedAt ? { failedAt: review.failedAt } : {}),
  ...(review.report ? { report: review.report } : {}),
});

/** Instrucciones que viajan con el encargo (recordatorio y respuesta al reclamar). */
export function reviewInstructions(review: GalleryReview): string {
  return [
    `Encargo Smart Gallery ${review.month} (${review.id}), vía ${review.via === 'drive' ? 'Drive (sin depender del PC)' : 'PC local'}.`,
    review.via === 'drive'
      ? `1. Criba las fotos nuevas de la carpeta privada de Drive «${review.entradaFolder}» (lo cribado y la cola de dudosas quedan referenciados en «${review.cribadoFolder}»): verifica que cada foto nueva está en la carpeta que debe y pertenece a la persona que debe (agrupación facial existente). Al terminar, la Helen local reconciliará en el PC cuando esté encendido.`
      : '1. Abre Smart Gallery en el navegador local y criba las fotos nuevas desde la última pasada: ejecuta los algoritmos y verifica que cada foto nueva está en la carpeta que debe y pertenece a la persona que debe (agrupación facial existente).',
    `2. Correcciones automáticas solo con confianza >= ${review.confidenceThreshold}, registrando cada cambio (qué foto por hash/ruta relativa, de dónde a dónde, confianza) y que sea reversible.`,
    '3. Lo que no llegue al umbral no se toca: va a la cola de dudosas del informe para que Eneko decida.',
    '4. Nada de borrar sin el OK de Eneko: duplicadas, ráfagas y espacio recuperable se proponen en el informe, no se ejecutan.',
    review.driveUpload
      ? '5. Este encargo sí autoriza subir imágenes nuevas a Drive; di en el informe cuántas subiste.'
      : '5. No subas imágenes nuevas a Drive desde fuera: esa opción está desactivada en este encargo (mover dentro de Drive al cribar sí, como corrección registrada).',
    '6. Devuelve el informe por la API (POST .../report) solo con conteos, clasificaciones, correcciones, dudosas y propuestas: referencias relativas y hashes, nunca fotos ni rutas completas.',
    ...(review.note ? [`Nota del encargo: ${review.note}`] : []),
  ].join('\n');
}

/** Resumen corto para el recordatorio cuando el informe llega. */
export function reportSummaryText(review: GalleryReview): string {
  const report = review.report;
  if (!report) return `Encargo Smart Gallery ${review.month}: sin informe todavía.`;
  const mb = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;
  return [
    `Informe Smart Gallery ${review.month} listo (${review.id}). Nada se ha borrado.`,
    `Fotos nuevas: ${report.newPhotos.count} (${report.newPhotos.classified} clasificadas). Correcciones aplicadas con confianza alta: ${report.correctionsTotal ?? report.corrections.length}, todas reversibles y registradas en el informe.`,
    `Dudosas esperando tu decisión: ${report.doubtfulTotal ?? report.doubtful.length}. Duplicadas: ${report.duplicates.files} en ${report.duplicates.groups} grupos. Ráfagas: ${report.bursts.photos} fotos en ${report.bursts.groups} grupos. Espacio recuperable propuesto: ${mb(report.recoverableBytes)}.`,
    'Las propuestas de limpieza esperan tu OK; ningún endpoint borra.',
    ...(report.summary ? [report.summary] : []),
  ].join('\n');
}

/* --- Esquema del informe: estricto, sin fotos ni rutas completas --- */

const count = z.number().int().min(0).max(10_000_000);
const bytes = z.number().int().min(0).max(1_000_000_000_000_000);
const confidence = z.number().min(0).max(1);

/** Ruta relativa a la galería: nada de absolutas, `..`, unidades ni URLs. */
export const galleryRelativePathSchema = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine(
    (path) =>
      !path.startsWith('/') &&
      !path.startsWith('~') &&
      !path.includes('\\') &&
      !path.includes('://') &&
      !/^[a-zA-Z]:/.test(path) &&
      path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..'),
    { message: 'Solo rutas relativas a la galería, sin rutas completas ni enlaces.' },
  );

/** Texto libre sin URLs ni rutas absolutas coladas dentro. */
const safeText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(
      (text) =>
        !text.includes('://') &&
        !/(^|\s)(\/(home|Users|var|etc|mnt|media|Volumes|private|tmp|root)\/|[a-zA-Z]:\\)/.test(text),
      { message: 'Sin URLs ni rutas completas: referencias relativas o hashes.' },
    );

const refSchema = z
  .object({
    hash: z.string().regex(/^[a-fA-F0-9]{8,128}$/, 'El hash va en hexadecimal.'),
    relativePath: galleryRelativePathSchema.optional(),
    bytes: bytes.optional(),
  })
  .strict();

const correctionSchema = z
  .object({
    action: z.enum(['mover_carpeta', 'reasignar_persona', 'etiquetar']),
    ref: refSchema,
    from: safeText(300),
    to: safeText(300),
    confidence,
    appliedAt: z.string().max(40).optional(),
  })
  .strict();

const doubtfulSchema = z
  .object({
    ref: refSchema,
    reason: safeText(300),
    suggestedFolder: galleryRelativePathSchema.optional(),
    suggestedPerson: safeText(80).optional(),
    confidence: confidence.optional(),
  })
  .strict();

const proposalSchema = z
  .object({
    kind: z.enum(['duplicadas', 'rafagas', 'capturas', 'videos_grandes', 'borrosas', 'otro']),
    title: safeText(160),
    detail: safeText(600).optional(),
    files: count,
    recoverableBytes: bytes,
    sampleRefs: z.array(refSchema).max(20).optional(),
  })
  .strict();

/**
 * El informe tal como lo devuelve el agente local. Estricto a propósito: un
 * campo extra (una URL de foto, una ruta completa) hace fallar la validación
 * en vez de colarse hasta la Helen externa.
 */
export const galleryReportSchema = z
  .object({
    summary: safeText(1000).optional(),
    generatedAt: z.string().max(40).optional(),
    newPhotos: z
      .object({
        count,
        since: z.string().max(40).optional(),
        classified: count,
        unclassified: count.optional(),
      })
      .strict(),
    classifications: z
      .array(z.object({ label: safeText(120), count }).strict())
      .max(500)
      .default([]),
    totals: z
      .object({ photos: count, videos: count.optional(), screenshots: count.optional(), totalBytes: bytes.optional() })
      .strict(),
    duplicates: z
      .object({ groups: count, files: count, recoverableBytes: bytes, examples: z.array(refSchema).max(20).optional() })
      .strict(),
    bursts: z
      .object({ groups: count, photos: count, recoverableBytes: bytes.optional(), examples: z.array(refSchema).max(20).optional() })
      .strict(),
    recoverableBytes: bytes,
    corrections: z.array(correctionSchema).max(1000).default([]),
    correctionsTotal: count.optional(),
    doubtful: z.array(doubtfulSchema).max(500).default([]),
    doubtfulTotal: count.optional(),
    proposals: z.array(proposalSchema).max(50).default([]),
    drive: z.object({ enabled: z.boolean(), uploaded: count }).strict().optional(),
  })
  .strict()
  .transform(
    (report): GalleryReport => ({
      ...report,
      corrections: report.corrections.map((one) => ({ ...one, reversible: true as const })),
      proposals: report.proposals.map((one) => ({ ...one, requiresApproval: true as const })),
    }),
  );

export const galleryMonthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'El mes va como YYYY-MM.')
  .refine((month) => {
    const year = Number(month.slice(0, 4));
    return year >= 2020 && year <= 2100;
  }, 'Ese mes no parece de este siglo.');
