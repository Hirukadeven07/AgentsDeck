import type { Step, Trace } from './types';

/**
 * Builds a Trace from partial steps, filling i, at (1s apart), agent, text and isError.
 * A plain module (no test runner import) so demo data shipped in the app can use it too.
 */
export function trace(steps: Partial<Step>[], over: Partial<Trace> = {}): Trace {
  const base = 1_700_000_000_000;
  const full: Step[] = steps.map((s, i) => ({
    i,
    at: base + i * 1000,
    kind: 'assistant',
    agent: 'main',
    text: '',
    isError: false,
    ...s,
  }));
  return {
    id: 's1',
    project: 'demo',
    title: 'Demo session',
    startedAt: base,
    endedAt: base + Math.max(0, full.length - 1) * 1000,
    steps: full,
    agents: [],
    ...over,
  };
}
