import type { Trace } from '../types';
import { parseClaudeSession } from './claudeCode';
import { groupSessions, type PickedLog, type SessionGroup, type Skipped } from './pick';

export type Progress = { done: number; total: number };

/** The in-thread core: reads and parses each group in turn. Used by the worker, and as the fallback without one. */
export async function parseGroups(groups: SessionGroup[], onProgress?: (p: Progress) => void): Promise<Trace[]> {
  const traces: Trace[] = [];
  const total = groups.length;
  let done = 0;
  for (const g of groups) {
    const main = await g.main.text();
    const subagents = await Promise.all(
      g.subagents.map(async (s) => ({ text: await s.log.text(), meta: s.meta ? await s.meta.text() : undefined })),
    );
    const trace = parseClaudeSession(main, subagents);
    if (trace) traces.push(trace);
    onProgress?.({ done: ++done, total });
  }
  if (total === 0) onProgress?.({ done: 0, total: 0 });
  return traces;
}

type WorkerMessage = ({ type: 'progress' } & Progress) | { type: 'done'; traces: Trace[] }
  | { type: 'error'; message: string };

/** Parses the session logs among the picked files, in a Web Worker so the page stays responsive. */
export async function loadSessions(
  files: Iterable<PickedLog>,
  onProgress?: (p: Progress) => void,
): Promise<{ traces: Trace[]; skipped: Skipped }> {
  const { groups, skipped } = groupSessions(files);
  if (typeof Worker === 'undefined') return { traces: await parseGroups(groups, onProgress), skipped };

  const traces = await new Promise<Trace[]>((resolve, reject) => {
    const worker = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' });
    const finish = (fn: () => void) => {
      worker.terminate();
      fn();
    };
    worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
      const msg = e.data;
      if (msg.type === 'progress') onProgress?.({ done: msg.done, total: msg.total });
      else if (msg.type === 'done') finish(() => resolve(msg.traces));
      else finish(() => reject(new Error(msg.message)));
    };
    worker.onerror = (e) => finish(() => reject(new Error(e.message || 'Reading the session files failed.')));
    worker.onmessageerror = () => finish(() => reject(new Error('Reading the session files failed.')));
    worker.postMessage({ groups });
  });
  return { traces, skipped };
}
