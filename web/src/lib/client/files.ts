import type { ChatRequest } from '../contract';

type Attached = NonNullable<ChatRequest['files']>[number];

const MAX_SIDE = 1600;
/** Base64 grows by a third and the server admits 4.5 MB per request. */
export const MAX_BYTES = 3_000_000;

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Photos leave the phone small: enough to read a ticket, a tenth of the original. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('empty image'))), 'image/jpeg', 0.8));
}

export async function attach(files: File[]): Promise<{ attached: Attached[]; refused: string | null }> {
  const attached: Attached[] = [];
  let bytes = 0;
  for (const file of files.slice(0, 4)) {
    const photo = file.type.startsWith('image/');
    if (!photo && file.type !== 'application/pdf') return { attached, refused: `${file.name}: solo entiendo fotos y PDF.` };
    const blob = photo ? await shrink(file).catch(() => null) : file;
    if (!blob) return { attached, refused: `No he podido abrir ${file.name}.` };
    bytes += blob.size;
    if (bytes > MAX_BYTES) return { attached, refused: `${file.name} pesa demasiado: entre todos, 3 MB como mucho.` };
    attached.push({ name: file.name, mime: photo ? 'image/jpeg' : 'application/pdf', data: await base64(blob) });
  }
  return { attached, refused: files.length > 4 ? 'Cuatro archivos por mensaje como mucho.' : null };
}
