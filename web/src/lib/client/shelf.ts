/**
 * What waits in this phone until it can reach her: what he said or ticked without connection, and what other apps
 * have shared. The service worker writes here too, so nothing in this file counts on having a page around.
 */
import type { ActionRequest, ChatRequest } from '../contract';

/** Something he said or did that has not reached her yet. */
export interface Waiting {
  /** The server uses it to not do the same thing twice. */
  id: string;
  /** When he said it: what he calls "mañana" counts from there. */
  at: string;
  /** Whose it is. Nobody else gets to send it. */
  who: string;
  say?: Pick<ChatRequest, 'text' | 'audio' | 'files'>;
  act?: ActionRequest;
}

export interface Shared {
  id: string;
  text: string;
  files: File[];
}

interface Shelves {
  outbox: Waiting;
  shared: Shared;
}
type Name = keyof Shelves;

let opening: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('helen', 1);
    request.onupgradeneeded = () => {
      for (const name of ['outbox', 'shared'] satisfies Name[]) request.result.createObjectStore(name, { keyPath: 'id' });
    };
    request.onsuccess = () => {
      // The phone may close it to make room: the next time it is opened again.
      request.result.onclose = () => (opening = null);
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  }).catch((error: unknown) => {
    opening = null;
    throw error;
  });
  return opening;
}

async function work<T>(name: Name, mode: IDBTransactionMode, job: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(name, mode);
    const request = job(transaction.objectStore(name));
    // At once: if he closes the page right after the tap, it is already done.
    transaction.commit?.();
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

export const keep = async <N extends Name>(name: N, item: Shelves[N]): Promise<void> => void (await work(name, 'readwrite', (store) => store.put(item)));
export const kept = <N extends Name>(name: N): Promise<Array<Shelves[N]>> => work(name, 'readonly', (store) => store.getAll());
export const drop = (name: Name, id: string): Promise<void> => work(name, 'readwrite', (store) => store.delete(id));
export const empty = (name: Name): Promise<void> => work(name, 'readwrite', (store) => store.clear());

/** What waits is sent by one at a time: this page, another one that is open or the service worker. Two at once would send it twice. */
export async function alone(job: () => Promise<void>): Promise<void> {
  if (!navigator.locks) return job();
  await navigator.locks.request('helen-outbox', job);
}
