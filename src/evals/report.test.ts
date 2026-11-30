import { describe, expect, it } from 'vitest';
import { runChecks, type CheckResults } from './checks';
import { buildReport, byAgent, firstFailure, hotspot, stateOf } from './report';
import { emptyEvals, setReview } from './reviews';
import { trace } from './testing';
import type { Step } from './types';

const good: Partial<Step>[] = [{ kind: 'user' }, { kind: 'assistant' }];
const bad: Partial<Step>[] = [
  { kind: 'user' },
  { kind: 'tool_call', tool: 'Read', callId: 'c1' },
  { kind: 'tool_result', tool: 'Read', callId: 'c1' },
  { kind: 'tool_call', tool: 'Bash', callId: 'c2' },
  { kind: 'tool_result', tool: 'Bash', callId: 'c2', isError: true },
  { kind: 'assistant' },
];

function run(...ts: ReturnType<typeof trace>[]) {
  return new Map<string, CheckResults>(ts.map((t) => [t.id, runChecks(t)]));
}

describe('buildReport', () => {
  const ts = [trace(good, { id: 'a' }), trace(bad, { id: 'b' }), trace(bad, { id: 'c' }), trace(bad, { id: 'd' })];
  const results = run(...ts);

  it('works out pass-all and per-check rates', () => {
    const r = buildReport(ts, results, emptyEvals);
    expect(r.traces).toBe(4);
    expect(r.passAll).toBe(0.25);
    const te = r.perCheck.find((c) => c.id === 'tool-error')!;
    expect(te.failed).toBe(3);
    expect(te.rate).toBe(0.75);
  });

  it('returns zeros for no traces', () => {
    const r = buildReport([], new Map(), emptyEvals);
    expect(r.passAll).toBe(0);
    expect(r.perCheck.every((c) => c.rate === 0)).toBe(true);
  });

  it('counts only reviews of loaded traces, defers excluded', () => {
    let e = setReview(emptyEvals, 'a', { verdict: 'pass', note: '', types: [], at: 1 });
    e = setReview(e, 'b', { verdict: 'fail', note: '', types: ['x', 'y'], at: 2 });
    e = setReview(e, 'c', { verdict: 'defer', note: '', types: [], at: 3 });
    e = setReview(e, 'gone', { verdict: 'fail', note: '', types: ['x'], at: 4 });
    e = { ...e, types: [{ id: 'x', name: 'X' }, { id: 'y', name: 'Y' }] };
    const r = buildReport(ts, results, e);
    expect(r.reviewed).toBe(2);
    expect(r.reviewFailed).toBe(1);
    expect(r.failureTypes).toEqual([{ id: 'x', name: 'X', count: 1 }, { id: 'y', name: 'Y', count: 1 }]);
  });
});

describe('firstFailure and stateOf', () => {
  it('finds the smallest failing step', () => {
    const t = trace(bad);
    expect(firstFailure(t, runChecks(t))).toBe(4);
    const g = trace(good);
    expect(firstFailure(g, runChecks(g))).toBeNull();
  });

  it('names a step by tool, user or reply', () => {
    const t = trace(bad);
    expect(t.steps.map(stateOf)).toEqual(['user', 'Read', 'Read', 'Bash', 'Bash', 'reply']);
  });
});

describe('hotspot', () => {
  it('counts Read ok then Bash error as Read to Bash', () => {
    const t = trace(bad);
    const h = hotspot([t], run(t));
    expect(h.counts[h.rows.indexOf('Read')][h.cols.indexOf('Bash')]).toBe(1);
  });

  it('puts a failure before any tool in row start', () => {
    const t = trace([{ kind: 'user' }, { kind: 'tool_call', tool: 'Bash', callId: 'c' }]);
    const h = hotspot([t], run(t));
    expect(h.rows).toContain('start');
    expect(h.counts[h.rows.indexOf('start')][h.cols.indexOf('Bash')]).toBe(1);
  });

  it('folds the rest into other past top', () => {
    const ts = Array.from({ length: 10 }, (_, i) =>
      trace([{ kind: 'tool_call', tool: `T${i}`, callId: 'c' }, { kind: 'tool_result', tool: `T${i}`, callId: 'c', isError: true }, { kind: 'assistant' }], { id: `s${i}` }),
    );
    const h = hotspot(ts, run(...ts), 8);
    expect(h.cols).toContain('other');
    expect(h.cols.length).toBeLessThanOrEqual(9);
  });
});

describe('byAgent', () => {
  const explore = (id: string, error: boolean): Partial<Step>[] => [
    { kind: 'tool_result', tool: 'Grep', agent: id, isError: error },
    { kind: 'assistant', agent: id },
  ];
  const ts = [
    trace([{ kind: 'user' }, ...explore('x1', false), ...explore('x2', true), { kind: 'assistant' }], {
      id: 'a',
      agents: [{ id: 'x1', type: 'Explore' }, { id: 'x2', type: 'Explore' }],
    }),
    trace([...bad, ...explore('p1', false)], { id: 'b', agents: [{ id: 'p1', type: 'Plan' }] }),
  ];

  it('gives one row per agent type, main agent first, with each use judged on its own steps', () => {
    expect(byAgent(ts)).toEqual([
      { type: 'Main agent', uses: 2, failed: 1, passRate: 0.5 },
      { type: 'Explore', uses: 2, failed: 1, passRate: 0.5 },
      { type: 'Plan', uses: 1, failed: 0, passRate: 1 },
    ]);
  });

  it('is in the report', () => {
    expect(buildReport(ts, run(...ts), emptyEvals).byAgent.map((a) => a.type)).toEqual(['Main agent', 'Explore', 'Plan']);
  });
});
