import { describe, expect, it } from 'vitest';
import type { CheckResults } from './checks';
import { QUEUE_SIZE, buildQueue } from './sample';
import { trace } from './testing';

const ok = { pass: true, why: '' };
const allPass = (): CheckResults => ({ 'tool-error': ok, rejected: ok, 'retry-loop': ok, unfinished: ok, 'subagent-failed': ok });
const failing = (): CheckResults => ({ ...allPass(), 'tool-error': { pass: false, step: 0, why: 'x' } });

/** n traces; even ones fail a check, odd ones pass. Step counts vary so outliers exist. */
function fixture(n: number) {
  const traces = Array.from({ length: n }, (_, k) =>
    trace(Array.from({ length: 1 + (k % 37) }, () => ({})), { id: `t${k}`, endedAt: 1_700_000_000_000 + k * 1000 }));
  const results = new Map(traces.map((t, k) => [t.id, k % 2 === 0 ? failing() : allPass()]));
  return { traces, results };
}

describe('buildQueue', () => {
  it('returns 100 unique ids from 300 traces', () => {
    const { traces, results } = fixture(300);
    const q = buildQueue(traces, results, 1);
    expect(q).toHaveLength(QUEUE_SIZE);
    expect(new Set(q).size).toBe(QUEUE_SIZE);
  });

  it('keeps a random share: 20+ passing traces outside the 20 biggest passing ones', () => {
    const { traces, results } = fixture(300);
    const passing = traces.filter((t) => results.get(t.id)!['tool-error'].pass);
    const outliers = new Set([...passing].sort((a, b) => b.steps.length - a.steps.length).slice(0, 20).map((t) => t.id));
    const q = buildQueue(traces, results, 7);
    const random = q.filter((id) => results.get(id)!['tool-error'].pass && !outliers.has(id));
    expect(random.length).toBeGreaterThanOrEqual(20);
  });

  it('is deterministic per seed and differs across seeds', () => {
    const { traces, results } = fixture(300);
    expect(buildQueue(traces, results, 5)).toEqual(buildQueue(traces, results, 5));
    expect(buildQueue(traces, results, 5)).not.toEqual(buildQueue(traces, results, 6));
  });

  it('returns every trace once when there are fewer than 100', () => {
    const { traces, results } = fixture(40);
    const q = buildQueue(traces, results, 3);
    expect([...q].sort()).toEqual(traces.map((t) => t.id).sort());
  });

  it('tops up with failing traces when passing ones run out', () => {
    const { traces } = fixture(150);
    const results = new Map(traces.map((t) => [t.id, failing()]));
    const q = buildQueue(traces, results, 2);
    expect(q).toHaveLength(100);
    expect(new Set(q).size).toBe(100);
  });

  it('leaves out sessions already reviewed', () => {
    const { traces, results } = fixture(150);
    const reviewed = new Set(buildQueue(traces, results, 1));
    const next = buildQueue(traces, results, 2, (id) => reviewed.has(id));
    expect(next).toHaveLength(50);
    expect(next.some((id) => reviewed.has(id))).toBe(false);
  });

  it('is empty when every session is reviewed', () => {
    const { traces, results } = fixture(20);
    expect(buildQueue(traces, results, 1, () => true)).toEqual([]);
  });

  it('counts a trace with no results as passing', () => {
    const { traces } = fixture(10);
    expect(buildQueue(traces, new Map(), 1)).toHaveLength(10);
  });
});
