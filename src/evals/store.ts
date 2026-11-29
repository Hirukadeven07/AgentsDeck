import type { Trace } from './types';

/**
 * Keeps parsed session traces in this browser so they survive a reload.
 * Traces are already trimmed when they get here. If the browser blocks storage (private mode,
 * site data off), `openStore` hands back an in-memory store: it works for the visit and is lost on reload.
 */

export interface TraceStore {
  kind: 'browser' | 'memory';
  load(): Promise<Trace[]>;
  /** Replaces everything stored with `traces`. */
  save(traces: Trace[]): Promise<void>;
  clear(): Promise<void>;
}

export function memoryStore(): TraceStore {
  let held: Trace[] = [];
  return {
    kind: 'memory',
    load: async () => [...held],
    save: async (traces) => { held = [...traces]; },
    clear: async () => { held = []; },
  };
}

/** Traces by id, with `fresh` winning over `old`, newest session first (equal times by id). */
export function mergeTraces(old: Trace[], fresh: Trace[]): Trace[] {
  const byId = new Map<string, Trace>();
  for (const t of [...old, ...fresh]) byId.set(t.id, t);
  return [...byId.values()].sort((a, b) => b.endedAt - a.endedAt || a.id.localeCompare(b.id));
}

const DB = 'agentsdeck-evals';
const STORE = 'traces';

/** How long to wait for IndexedDB to open: some private modes never answer at all. */
export const OPEN_TIMEOUT_MS = 2000;

const wrap = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
  });

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB open was blocked'));
  });
}

function browserStore(db: IDBDatabase): TraceStore {
  return {
    kind: 'browser',
    // async, so a closed connection rejects instead of throwing
    load: async () => wrap<Trace[]>(db.transaction(STORE).objectStore(STORE).getAll()),
    async save(traces) {
      const tx = db.transaction(STORE, 'readwrite');
      const finished = done(tx);
      try {
        const os = tx.objectStore(STORE);
        os.clear();
        traces.forEach((t) => os.put(t));
      } catch (e) {
        // a trace that cannot be cloned must not leave a partial save behind
        finished.catch(() => {});
        tx.abort();
        throw e;
      }
      await finished;
    },
    async clear() {
      const tx = db.transaction(STORE, 'readwrite');
      const finished = done(tx);
      tx.objectStore(STORE).clear();
      await finished;
    },
  };
}

/** The IndexedDB store, or an in-memory one when IndexedDB is missing, fails to open or does not answer in time. */
export async function openStore(): Promise<TraceStore> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (typeof indexedDB === 'undefined') return memoryStore();
    const opening = openDb();
    const timedOut = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), OPEN_TIMEOUT_MS);
    });
    const won = await Promise.race([opening, timedOut]);
    if (won === 'timeout') {
      // if it opens after all, nobody will use it: close it
      opening.then((db) => db.close(), () => {});
      return memoryStore();
    }
    return browserStore(won);
  } catch {
    return memoryStore();
  } finally {
    clearTimeout(timer);
  }
}
