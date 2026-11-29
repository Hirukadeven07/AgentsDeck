import { useMemo, useState, useSyncExternalStore } from 'react';
import type { KeyValueStore } from '../connect/remember';
import { browserStore } from '../lib/browserStore';
import { runChecks, type CheckResults } from './checks';
import { addType as addTypeTo, loadEvals, saveEvals, setReview, type EvalsState, type Review } from './reviews';
import { buildQueue } from './sample';
import type { Progress } from './sources/load';
import { MAX_SESSIONS, type PickedLog, type Skipped } from './sources/pick';
import { mergeTraces, openStore, type TraceStore } from './store';
import type { Trace } from './types';

/**
 * Everything the AI evals tab works from: the sessions (demo ones until some are connected),
 * their check results, and the person's reviews. Lives in Root, so it outlasts a project switch.
 * The logic is a plain object (`createEvals`) with its browser parts passed in, so tests need no browser;
 * `useEvals` only subscribes React to it. Nothing is opened or read until the tab calls `start()`.
 */

export interface EvalsApi {
  /** Empty until `start()`, then for a moment while the stored sessions and the demo ones load. */
  traces: Trace[];
  /** True while no sessions are loaded, so `traces` holds the demo sessions. */
  demo: boolean;
  /** Worked out when first read, not before. */
  results: Map<string, CheckResults>;
  evals: EvalsState;
  /** False when sessions or reviews will be lost on reload: storage is blocked, full or unavailable. */
  remembered: boolean;
  progress: Progress | null;
  skipped: Skipped | null;
  error: string | null;
  /** Opens the store and loads the stored and demo sessions. Safe to call again: it loads once. */
  start(): void;
  /** Reads the picked folder, merges it with the stored sessions, saves, and picks a review queue if there is none. */
  connect(files: FileList): Promise<void>;
  /** Clears the stored sessions; reviews stay. */
  forget(): Promise<void>;
  review(traceId: string, r: Review): void;
  addType(name: string): string;
  newQueue(): void;
  /** Replaces every review, failure type and the queue with an imported export. */
  importReviews(state: EvalsState): void;
}

export function resultsOf(traces: Trace[]): Map<string, CheckResults> {
  return new Map(traces.map((t) => [t.id, runChecks(t)]));
}

/** The queued ids that are loaded right now: a queue from other sessions (demo ones, or forgotten ones) is no queue. */
export function queueOf(queue: string[], traces: Trace[]): string[] {
  const loaded = new Set(traces.map((t) => t.id));
  return queue.filter((id) => loaded.has(id));
}

/** Where a review sitting starts: the first queued session nobody has reviewed, else the first deferred one, else the first. */
export function firstToReview(queue: string[], reviews: Record<string, Review>): string | undefined {
  return queue.find((id) => !reviews[id]) ?? queue.find((id) => reviews[id].verdict === 'defer') ?? queue[0];
}

/** A pass or a fail: a deferred session still waits for its review. */
export const isReviewed = (reviews: Record<string, Review>, id: string) => !!reviews[id] && reviews[id].verdict !== 'defer';

/**
 * Whether to offer a new review queue: only when loaded sessions nobody has reviewed are left
 * out of the current one. A new queue holds only those, so with none left it would be empty.
 */
export function offerNewQueue(queue: string[], traces: Trace[], reviews: Record<string, Review>): boolean {
  const queued = new Set(queue);
  return traces.some((t) => !queued.has(t.id) && !isReviewed(reviews, t.id));
}

export const NEW_QUEUE_QUESTION = 'Start a new queue? Your reviews are kept.';

/** What to ask before replacing the queue: only a part-reviewed one needs asking; reviews are kept either way. */
export function newQueueQuestion(queue: string[], reviews: Record<string, Review>): string | null {
  const done = queue.filter((id) => isReviewed(reviews, id)).length;
  return done > 0 && done < queue.length ? NEW_QUEUE_QUESTION : null;
}

export const NONE_FOUND = 'No Claude Code sessions in that folder. Pick the projects folder inside .claude.';

export type Loader = (files: PickedLog[], onProgress: (p: Progress) => void) => Promise<{ traces: Trace[]; skipped: Skipped }>;

/** What the browser provides; tests pass fakes. */
export interface EvalsDeps {
  kv: KeyValueStore | null;
  openStore(): Promise<TraceStore>;
  load: Loader;
  demo(): Promise<Trace[]>;
  now(): number;
}

export interface EvalsSnapshot {
  stored: Trace[];
  demoTraces: Trace[];
  evals: EvalsState;
  remembered: boolean;
  progress: Progress | null;
  skipped: Skipped | null;
  error: string | null;
}

export type Evals = ReturnType<typeof createEvals>;

export function createEvals(deps: EvalsDeps) {
  let s: EvalsSnapshot = {
    stored: [],
    demoTraces: [],
    evals: deps.kv ? loadEvals(deps.kv) : { reviews: {}, types: [], queue: [] },
    remembered: deps.kv !== null,
    progress: null,
    skipped: null,
    error: null,
  };
  const subs = new Set<() => void>();
  const set = (patch: Partial<EvalsSnapshot>) => {
    s = { ...s, ...patch };
    subs.forEach((f) => f());
  };
  const commit = (evals: EvalsState) => set(deps.kv && saveEvals(evals, deps.kv) ? { evals } : { evals, remembered: false });

  let cache: { traces: Trace[]; results: Map<string, CheckResults> } | null = null;
  const results = (traces: Trace[]) => {
    if (cache?.traces !== traces) cache = { traces, results: resultsOf(traces) };
    return cache.results;
  };
  const traces = () => (s.stored.length ? s.stored : s.demoTraces);

  // resolves once the store is open and its sessions are loaded, so a connect never saves over them
  let ready: Promise<TraceStore> | null = null;
  const start = () => {
    if (ready) return ready;
    ready = deps.openStore().then(async (store) => {
      if (store.kind === 'memory') set({ remembered: false });
      try {
        const saved = await store.load();
        if (saved.length) set({ stored: mergeTraces(saved, s.stored) });
      } catch {
        set({ remembered: false });
      }
      return store;
    });
    // the demo sessions show only once it is clear none are stored
    Promise.all([ready, deps.demo()])
      .then(([, demoTraces]) => set({ demoTraces }))
      .catch(() => set({ error: 'The demo sessions did not load. Reload the page to try again.' }));
    return ready;
  };

  return {
    start,
    get: () => s,
    subscribe(f: () => void) {
      subs.add(f);
      return () => void subs.delete(f);
    },
    traces,
    results,

    async connect(files: Iterable<PickedLog> | ArrayLike<PickedLog>) {
      // copy first, before any await: the page clears the file input right after this call, which empties the same FileList
      const picked = Array.from(files);
      set({ error: null, skipped: null, progress: { done: 0, total: 0 } });
      try {
        const store = await start();
        const found = await deps.load(picked, (progress) => set({ progress }));
        // sessions were there but skipped: the skipped line says why, so "none found" would be wrong
        if (!found.traces.length) return set({ skipped: found.skipped, error: found.skipped.tooBig || found.skipped.unreadable ? null : NONE_FOUND });
        // newest first, so picking again and again never stores more than the newest MAX_SESSIONS
        const merged = mergeTraces(s.stored, found.traces).slice(0, MAX_SESSIONS);
        // picked sessions older than everything kept fall off the cap: count them, so the skipped line says so
        const kept = new Set(merged.map((t) => t.id));
        const cappedAway = found.traces.filter((t) => !kept.has(t.id)).length;
        set({ stored: merged, skipped: { ...found.skipped, overCap: found.skipped.overCap + cappedAway } });
        await store.save(merged).catch(() => set({ remembered: false }));
        const reviews = s.evals.reviews;
        if (!queueOf(s.evals.queue, merged).length) commit({ ...s.evals, queue: buildQueue(merged, results(merged), deps.now(), (id) => isReviewed(reviews, id)) });
      } catch (e) {
        set({ error: e instanceof Error && e.message ? e.message : 'Reading the session files failed.' });
      } finally {
        set({ progress: null });
      }
    },

    async forget() {
      // wait for the first load, or it would bring the sessions back after they were cleared
      const store = await start();
      set({ stored: [], skipped: null, error: null });
      await store.clear().catch(() => set({ remembered: false }));
    },

    review: (traceId: string, r: Review) => commit(setReview(s.evals, traceId, r)),

    addType(name: string) {
      const { state, id } = addTypeTo(s.evals, name);
      if (state !== s.evals) commit(state);
      return id;
    },

    newQueue() {
      const ts = traces();
      const reviews = s.evals.reviews;
      commit({ ...s.evals, queue: buildQueue(ts, results(ts), deps.now(), (id) => isReviewed(reviews, id)) });
    },

    importReviews: (state: EvalsState) => commit(state),
  };
}

const browserDeps = (): EvalsDeps => ({
  kv: browserStore(),
  openStore,
  // the parser loads only when someone connects sessions
  load: async (files, onProgress) => (await import('./sources/load')).loadSessions(files, onProgress),
  demo: async () => (await import('../data/mock/traces')).mockTraces,
  now: Date.now,
});

/** The API over one snapshot. Check results are worked out only when something reads them. */
export function apiOf(model: Evals, s: EvalsSnapshot): EvalsApi {
  const traces = s.stored.length ? s.stored : s.demoTraces;
  return {
    traces,
    demo: !s.stored.length,
    get results() {
      return model.results(traces);
    },
    evals: s.evals,
    remembered: s.remembered,
    progress: s.progress,
    skipped: s.skipped,
    error: s.error,
    start: model.start,
    connect: model.connect,
    forget: model.forget,
    review: model.review,
    addType: model.addType,
    newQueue: model.newQueue,
    importReviews: model.importReviews,
  };
}

/**
 * Subscribes React to the evals model. Nothing is loaded here: the AI evals tab calls `start()` when it
 * first shows, so the rest of the app never opens IndexedDB or reads sessions it does not show.
 */
export function useEvals(): EvalsApi {
  const [model] = useState(() => createEvals(browserDeps()));
  const s = useSyncExternalStore(model.subscribe, model.get, model.get);
  return useMemo(() => apiOf(model, s), [model, s]);
}
