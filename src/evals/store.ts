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

/** Traces by id, with `fresh` winning over `old`, newest session first. */
export function mergeTraces(old: Trace[], fresh: Trace[]): Trace[] {
  const byId = new Map<string, Trace>();
  for (const t of [...old, ...fresh]) byId.set(t.id, t);
  return [...byId.values()].sort((a, b) => b.endedAt - a.endedAt);
}

const DB = 'agentsdeck-evals';
const STORE = 'traces';

const wrap = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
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
    load: () => wrap<Trace[]>(db.transaction(STORE).objectStore(STORE).getAll()),
    async save(traces) {
      const tx = db.transaction(STORE, 'readwrite');
      const os = tx.objectStore(STORE);
      os.clear();
      traces.forEach((t) => os.put(t));
      await done(tx);
    },
    async clear() {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      await done(tx);
    },
  };
}

/** The IndexedDB store, or an in-memory one when IndexedDB is missing or fails to open. */
export async function openStore(): Promise<TraceStore> {
  try {
    if (typeof indexedDB === 'undefined') return memoryStore();
    return browserStore(await openDb());
  } catch {
    return memoryStore();
  }
}
