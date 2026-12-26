import { createSoloSession } from '@tinta/multiplayer';
import { createLogger, type DocumentSnapshot } from '@tinta/shared';
import { tr } from '../i18n/runtime.js';
import { getApp, pushNotice, setApp, useApp } from '../state/store.js';
import type { Editor } from './editor.js';

const log = createLogger('autosave');
const DB = 'tinta-autosave';
const STORE = 'documents';
const KEY = 'current';
/** Save this long after the last change... */
const QUIET_MS = 1500;
/** ...but never wait longer than this while changes keep coming. */
const MAX_WAIT_MS = 8000;

interface Saved {
  version: 1;
  /** The editor id that authored this tab's ops, remapped on restore so Undo keeps working. */
  selfId: string;
  fileName: string | null;
  savedAt: number;
  snapshot: DocumentSnapshot;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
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

/** Runs `fn` when the main thread is idle (so a save never lands in the middle of a stroke), within 2 s. */
function whenIdle(fn: () => void): void {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 2000 });
  else setTimeout(fn, 0);
}

/** One restore per page load, even when React mounts effects twice. */
let restoring: Promise<void> | null = null;

const read = () => run<Saved | undefined>('readonly', (store) => store.get(KEY) as IDBRequest<Saved | undefined>);
const write = (saved: Saved) => run('readwrite', (store) => store.put(saved, KEY));

function remapAuthor(snapshot: DocumentSnapshot, from: string, to: string): DocumentSnapshot {
  if (from === to) return snapshot;
  return { ...snapshot, history: snapshot.history.map((op) => (op.author === from ? { ...op, author: to } : op)) };
}

/** Loads the last autosaved picture into a fresh tab (still blank and solo), with its layers and Undo history. */
async function restore(editor: Editor): Promise<void> {
  const saved = await read();
  if (!saved || saved.version !== 1) return;
  if (editor.doc.seq !== 0 || editor.session.role !== 'solo' || getApp().busy) return;
  if (saved.snapshot.seq === 0 && saved.snapshot.history.length === 0) return;
  await editor.doc.sync({ type: 'full', snapshot: remapAuthor(saved.snapshot, saved.selfId, editor.selfId) });
  const previous = editor.session;
  editor.bindSession(createSoloSession({ selfId: editor.selfId, startSeq: editor.doc.seq, history: editor.doc.historyIndex() }));
  previous.leave();
  setApp({ fileName: saved.fileName });
  pushNotice('info', tr('notice.restored'), 4000);
}

/**
 * Keeps the current picture in IndexedDB so a reload, a closed tab or a crash never loses work, and restores it on
 * the next visit. Returns a disposer.
 */
export function installAutosave(editor: Editor): () => void {
  if (typeof indexedDB === 'undefined') return () => undefined;
  let ready = false;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let firstChange = 0;
  let saving: Promise<void> | null = null;
  let again = false;

  const save = async (): Promise<void> => {
    if (saving) {
      again = true;
      return saving;
    }
    saving = (async () => {
      try {
        const snapshot = await editor.doc.snapshot();
        await write({ version: 1, selfId: editor.selfId, fileName: getApp().fileName, savedAt: Date.now(), snapshot });
      } catch (error) {
        log.warn('autosave failed', error);
      } finally {
        saving = null;
      }
    })();
    await saving;
    if (again && !disposed) {
      again = false;
      await save();
    }
  };

  const schedule = () => {
    if (!ready || disposed) return;
    const now = performance.now();
    if (!timer) firstChange = now;
    if (timer) clearTimeout(timer);
    const wait = Math.max(0, Math.min(QUIET_MS, firstChange + MAX_WAIT_MS - now));
    timer = setTimeout(() => {
      timer = null;
      whenIdle(() => void save());
    }, wait);
  };

  const flush = () => {
    if (!timer) return;
    clearTimeout(timer);
    timer = null;
    void save();
  };

  restoring ??= restore(editor);
  void restoring
    .catch((error: unknown) => log.warn('could not restore the autosaved picture', error))
    .finally(() => {
      ready = !disposed;
    });

  const offs = [
    useApp.subscribe((s) => s.pixelsVersion, schedule),
    useApp.subscribe((s) => s.layers, schedule),
    useApp.subscribe((s) => s.canvasSize, schedule),
    useApp.subscribe((s) => s.fileName, schedule),
  ];
  const onHide = () => {
    if (document.visibilityState === 'hidden') flush();
  };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', flush);

  return () => {
    disposed = true;
    flush();
    for (const off of offs) off();
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', flush);
  };
}
