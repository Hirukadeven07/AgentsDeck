import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { browserStore } from '../lib/browserStore';
import { runChecks, type CheckResults } from './checks';
import { addType as addTypeTo, loadEvals, saveEvals, setReview, type EvalsState, type Review } from './reviews';
import { buildQueue } from './sample';
import type { Progress } from './sources/load';
import type { Skipped } from './sources/pick';
import { mergeTraces, openStore, type TraceStore } from './store';
import type { Trace } from './types';

/**
 * Everything the AI evals tab works from: the sessions (demo ones until some are connected),
 * their check results, and the person's reviews. Lives in Root, so it outlasts a project switch.
 */

export interface EvalsApi {
  /** Empty only for a moment at the start, while the stored sessions and the demo ones load. */
  traces: Trace[];
  /** True while no sessions are loaded, so `traces` holds the demo sessions. */
  demo: boolean;
  results: Map<string, CheckResults>;
  evals: EvalsState;
  /** False when sessions or reviews will be lost on reload: storage is blocked, full or unavailable. */
  remembered: boolean;
  progress: Progress | null;
  skipped: Skipped | null;
  error: string | null;
  /** Reads the picked folder, merges it with the stored sessions, saves, and picks a review queue if there is none. */
  connect(files: FileList): Promise<void>;
  /** Clears the stored sessions; reviews stay. */
  forget(): Promise<void>;
  review(traceId: string, r: Review): void;
  addType(name: string): string;
  newQueue(): void;
}

export function resultsOf(traces: Trace[]): Map<string, CheckResults> {
  return new Map(traces.map((t) => [t.id, runChecks(t)]));
}

/** The queued ids that are loaded right now: a queue from other sessions (demo ones, or forgotten ones) is no queue. */
export function queueOf(queue: string[], traces: Trace[]): string[] {
  const loaded = new Set(traces.map((t) => t.id));
  return queue.filter((id) => loaded.has(id));
}

const NONE_FOUND = 'No Claude Code sessions in that folder. Pick the projects folder inside .claude.';

export function useEvals(): EvalsApi {
  const kv = useRef(browserStore()).current;
  const [evals, setEvals] = useState<EvalsState>(() => (kv ? loadEvals(kv) : { reviews: {}, types: [], queue: [] }));
  const evalsRef = useRef(evals);
  const [stored, setStored] = useState<Trace[]>([]);
  const [demoTraces, setDemoTraces] = useState<Trace[]>([]);
  const storedRef = useRef(stored);
  const [remembered, setRemembered] = useState(kv !== null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [skipped, setSkipped] = useState<Skipped | null>(null);
  const [error, setError] = useState<string | null>(null);
  // resolves once the store is open and its sessions are loaded, so a connect never saves over them
  const ready = useRef<Promise<TraceStore> | null>(null);

  const keep = useCallback((ts: Trace[]) => {
    storedRef.current = ts;
    setStored(ts);
  }, []);

  const commit = useCallback(
    (next: EvalsState) => {
      evalsRef.current = next;
      setEvals(next);
      if (!kv || !saveEvals(next, kv)) setRemembered(false);
    },
    [kv],
  );

  useEffect(() => {
    if (ready.current) return;
    ready.current = openStore().then(async (store) => {
      if (store.kind === 'memory') setRemembered(false);
      try {
        const saved = await store.load();
        if (saved.length) keep(mergeTraces(saved, storedRef.current));
      } catch {
        setRemembered(false);
      }
      return store;
    });
    // the demo sessions load beside the store, and show only once it is clear none are stored
    Promise.all([ready.current, import('../data/mock/traces')])
      .then(([, m]) => setDemoTraces(m.mockTraces))
      .catch(() => setError('The demo sessions did not load. Reload the page to try again.'));
  }, [keep]);

  const demo = stored.length === 0;
  const traces = demo ? demoTraces : stored;
  const results = useMemo(() => resultsOf(traces), [traces]);

  const connect = useCallback(
    async (files: FileList) => {
      setError(null);
      setSkipped(null);
      setProgress({ done: 0, total: 0 });
      try {
        // the parser loads only when someone connects sessions
        const [{ loadSessions }, store] = await Promise.all([import('./sources/load'), ready.current ?? openStore()]);
        const found = await loadSessions(Array.from(files), setProgress);
        setSkipped(found.skipped);
        if (!found.traces.length) {
          if (!found.skipped.tooBig) setError(NONE_FOUND);
          return;
        }
        const merged = mergeTraces(storedRef.current, found.traces);
        keep(merged);
        await store.save(merged).catch(() => setRemembered(false));
        if (!queueOf(evalsRef.current.queue, merged).length) {
          commit({ ...evalsRef.current, queue: buildQueue(merged, resultsOf(merged), Date.now()) });
        }
      } catch (e) {
        setError(e instanceof Error && e.message ? e.message : 'Reading the session files failed.');
      } finally {
        setProgress(null);
      }
    },
    [keep, commit],
  );

  const forget = useCallback(async () => {
    // wait for the first load, or it would bring the sessions back after they were cleared
    const store = await (ready.current ?? openStore());
    keep([]);
    setSkipped(null);
    setError(null);
    await store.clear().catch(() => setRemembered(false));
  }, [keep]);

  const review = useCallback((traceId: string, r: Review) => commit(setReview(evalsRef.current, traceId, r)), [commit]);

  const addType = useCallback(
    (name: string) => {
      const { state, id } = addTypeTo(evalsRef.current, name);
      if (state !== evalsRef.current) commit(state);
      return id;
    },
    [commit],
  );

  const newQueue = useCallback(
    () => commit({ ...evalsRef.current, queue: buildQueue(traces, results, Date.now()) }),
    [commit, traces, results],
  );

  return { traces, demo, results, evals, remembered, progress, skipped, error, connect, forget, review, addType, newQueue };
}
