import { useSyncExternalStore } from 'react';
import { createLogger } from '@tinta/shared';

const log = createLogger('recent');
const DB = 'tinta';
const STORE = 'recent';
const LIMIT = 9;

/** A file opened or saved recently: a browser file handle, or a path in the desktop app. */
export interface RecentFile {
  id: string;
  name: string;
  time: number;
  handle?: FileSystemFileHandle;
  path?: string;
}

let entries: RecentFile[] = [];
let loaded = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = fn(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

async function load(): Promise<void> {
  if (loaded || typeof indexedDB === 'undefined') return;
  loaded = true;
  try {
    const all = await withStore<RecentFile[]>('readonly', (store) => store.getAll() as IDBRequest<RecentFile[]>);
    entries = all.sort((a, b) => b.time - a.time).slice(0, LIMIT);
    emit();
  } catch (error) {
    log.warn('could not read recent files', error);
  }
}

async function sameFile(a: RecentFile, b: Omit<RecentFile, 'id' | 'time'>): Promise<boolean> {
  if (a.path && b.path) return a.path.toLowerCase() === b.path.toLowerCase();
  if (a.handle && b.handle) return a.handle.isSameEntry(b.handle).catch(() => false);
  return false;
}

/** Puts a file at the top of the recent list (Paint keeps the last nine). */
export async function addRecent(file: Omit<RecentFile, 'id' | 'time'>): Promise<void> {
  if (!file.handle && !file.path) return;
  await load();
  const keep: RecentFile[] = [];
  for (const entry of entries) if (!(await sameFile(entry, file))) keep.push(entry);
  const entry: RecentFile = { ...file, id: crypto.randomUUID(), time: Date.now() };
  const dropped = [...entries.filter((e) => !keep.includes(e)), ...keep.slice(LIMIT - 1)];
  entries = [entry, ...keep.slice(0, LIMIT - 1)];
  emit();
  try {
    for (const old of dropped) await withStore('readwrite', (store) => store.delete(old.id));
    await withStore('readwrite', (store) => store.put(entry));
  } catch (error) {
    log.warn('could not store recent file', error);
  }
}

export async function removeRecent(id: string): Promise<void> {
  entries = entries.filter((entry) => entry.id !== id);
  emit();
  await withStore('readwrite', (store) => store.delete(id)).catch(() => undefined);
}

/** Chromium's permission methods on file handles (not in the TypeScript DOM types yet). */
interface PermissionHandle {
  queryPermission?(options: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission?(options: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
}

/** True when the handle may be used in \`mode\`, asking the person if the browser needs to. */
export async function ensurePermission(handle: FileSystemFileHandle, mode: 'read' | 'readwrite'): Promise<boolean> {
  const h = handle as FileSystemFileHandle & PermissionHandle;
  if (!h.queryPermission) return true;
  if ((await h.queryPermission({ mode })) === 'granted') return true;
  return (await h.requestPermission?.({ mode })) === 'granted';
}

type PathReader = (path: string) => Promise<File>;
let pathReader: PathReader | null = null;

/** The desktop app registers how to read a recent file by path. */
export function setRecentPathReader(reader: PathReader | null): void {
  pathReader = reader;
}

/** Reads a recent file, asking the browser for permission again when needed. Null when it is gone. */
export async function readRecent(entry: RecentFile): Promise<File | null> {
  try {
    if (entry.path) return pathReader ? await pathReader(entry.path) : null;
    const handle = entry.handle;
    if (!handle) return null;
    if (!(await ensurePermission(handle, 'read'))) return null;
    return await handle.getFile();
  } catch (error) {
    log.warn('could not read recent file', error);
    return null;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  void load();
  return () => listeners.delete(listener);
}

export function useRecentFiles(): RecentFile[] {
  return useSyncExternalStore(subscribe, () => entries);
}
