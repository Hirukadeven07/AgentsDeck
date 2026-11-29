import { describe, expect, it } from 'vitest';
import { CHECKS, runChecks, type CheckResults } from '../../evals/checks';
import { buildReport } from '../../evals/report';
import { emptyEvals } from '../../evals/reviews';
import { mockTraces } from './traces';

const results = new Map<string, CheckResults>(mockTraces.map((t) => [t.id, runChecks(t)]));
const report = buildReport(mockTraces, results, emptyEvals);

describe('mockTraces', () => {
  it('has about twenty sessions with unique ids', () => {
    expect(mockTraces.length).toBeGreaterThanOrEqual(18);
    expect(mockTraces.length).toBeLessThanOrEqual(24);
    expect(new Set(mockTraces.map((t) => t.id)).size).toBe(mockTraces.length);
  });

  it('fails every check in at least one session', () => {
    for (const c of CHECKS) expect(report.perCheck.find((p) => p.id === c.id)!.failed, c.id).toBeGreaterThan(0);
  });

  it('passes all checks for between 30% and 80% of sessions', () => {
    expect(report.passAll).toBeGreaterThan(0.3);
    expect(report.passAll).toBeLessThan(0.8);
  });

  it('is well formed: steps indexed, sorted in time, ended after started', () => {
    for (const t of mockTraces) {
      expect(t.title.length).toBeGreaterThan(5);
      expect(t.endedAt).toBeGreaterThanOrEqual(t.startedAt);
      t.steps.forEach((s, i) => expect(s.i).toBe(i));
      for (let i = 1; i < t.steps.length; i++) expect(t.steps[i].at).toBeGreaterThanOrEqual(t.steps[i - 1].at);
    }
  });

  it('contains no real Windows user path', () => {
    expect(JSON.stringify(mockTraces)).not.toMatch(/C:\\?Users/i);
  });
});
