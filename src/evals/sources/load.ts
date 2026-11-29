import type { Trace } from '../types';
import { parseClaudeSession } from './claudeCode';
import { groupSessions, type PickedLog, type SessionGroup, type Skipped } from './pick';

export type Progress = { done: number; total: number };

export type Parsed = { traces: Trace[]; unreadable: number };

/**
 * The in-thread core: reads and parses each group in turn. Used by the worker, and as the fallback without one.
 * A session that fails to read or parse (one still being written, a file gone since the pick) is skipped and
 * counted, so one bad session never loses the rest.
 */
export async function parseGroups(groups: SessionGroup[], onProgress?: (p: Progress) => void): Promise<Parsed> {
  const traces: Trace[] = [];
  const total = groups.length;
  let done = 0;
  let unreadable = 0;
  onProgress?.({ done, total });
  for (const g of groups) {
    try {
      const main = await g.main.text();
      const subagents = await Promise.all(
        g.subagents.map(async (s) => ({ text: await s.log.text(), meta: s.meta ? await s.meta.text() : undefined })),
      );
      const trace = parseClaudeSession(main, subagents, g.id);
      if (trace) traces.push(trace);
    } catch {
      unreadable++;
    }
    onProgress?.({ done: ++done, total });
  }
  return { traces, unreadable };
}

type WorkerMessage = ({ type: 'progress' } & Progress) | ({ type: 'done' } & Parsed) | { type: 'error'; message: string };

/** Parses the session logs among the picked files, in a Web Worker so the page stays responsive. */
export async function loadSessions(
  files: Iterable<PickedLog>,
  onProgress?: (p: Progress) => void,
): Promise<{ traces: Trace[]; skipped: Skipped }> {
  const { groups, skipped } = groupSessions(files);
  const parsed = typeof Worker === 'undefined' ? await parseGroups(groups, onProgress) : await inWorker(groups, onProgress);
  return { traces: parsed.traces, skipped: { ...skipped, unreadable: parsed.unreadable } };
}

function inWorker(groups: SessionGroup[], onProgress?: (p: Progress) => void): Promise<Parsed> {
  return new Promise<Parsed>((resolve, reject) => {
    const worker = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' });
    const finish = (fn: () => void) => {
      worker.terminate();
      fn();
    };
    worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
      const msg = e.data;
      if (msg.type === 'progress') onProgress?.({ done: msg.done, total: msg.total });
      else if (msg.type === 'done') finish(() => resolve({ traces: msg.traces, unreadable: msg.unreadable }));
      else finish(() => reject(new Error(msg.message)));
    };
    worker.onerror = (e) => finish(() => reject(new Error(e.message || 'Reading the session files failed.')));
    worker.onmessageerror = () => finish(() => reject(new Error('Reading the session files failed.')));
    worker.postMessage({ groups });
  });
}
