import { agentType, MAIN, MAIN_TYPE } from './agents';
import { agentChecks, CHECKS, passesAll, type CheckId, type CheckResults } from './checks';
import type { EvalsState } from './reviews';
import type { Step, Trace } from './types';

/** The numbers the evals overview shows, worked out from check results and a person's reviews. */

export interface Hotspot { rows: string[]; cols: string[]; counts: number[][] }
export interface Report {
  traces: number;
  /** Share 0..1 of traces passing every check. */
  passAll: number;
  perCheck: { id: CheckId; name: string; failed: number; rate: number }[];
  /** Reviews of loaded traces only; defers do not count as reviewed. */
  reviewed: number;
  reviewFailed: number;
  failureTypes: { id: string; name: string; count: number }[];
  hotspot: Hotspot;
  byAgent: AgentFigure[];
}

/** How one kind of agent did: every use of it across the sessions, and how many passed every check on their own steps. */
export interface AgentFigure { type: string; uses: number; failed: number; passRate: number }

const ratio = (n: number, of: number) => (of === 0 ? 0 : n / of);

/** The smallest failing step index across all checks, or null when everything passed. */
export function firstFailure(_t: Trace, r: CheckResults): number | null {
  const steps = Object.values(r).flatMap((c) => (!c.pass && c.step !== undefined ? [c.step] : []));
  return steps.length ? Math.min(...steps) : null;
}

export function stateOf(s: Step): string {
  if (s.kind === 'user') return 'user';
  if (s.kind === 'assistant') return 'reply';
  return s.tool ?? 'tool';
}

/** Keeps the `top` most frequent names (ties by name) and folds the rest into 'other'. */
function fold(names: string[], top: number): string[] {
  const count = new Map<string, number>();
  names.forEach((n) => count.set(n, (count.get(n) ?? 0) + 1));
  const ranked = [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n);
  return ranked.length > top ? [...ranked.slice(0, top), 'other'] : ranked;
}

/** Where sessions go wrong: how often a failure follows each kind of step. */
export function hotspot(traces: Trace[], results: Map<string, CheckResults>, top = 8): Hotspot {
  const moves: { from: string; to: string }[] = [];
  for (const t of traces) {
    const r = results.get(t.id);
    const at = r && firstFailure(t, r);
    if (at == null) continue;
    const before = t.steps.filter((s) => s.i < at && s.kind === 'tool_result' && !s.isError).at(-1);
    const failing = t.steps.find((s) => s.i === at);
    if (failing) moves.push({ from: before?.tool ?? 'start', to: stateOf(failing) });
  }
  const rows = fold(moves.map((m) => m.from), top);
  const cols = fold(moves.map((m) => m.to), top);
  const counts = rows.map(() => cols.map(() => 0));
  for (const m of moves) {
    const r = rows.includes(m.from) ? rows.indexOf(m.from) : rows.indexOf('other');
    const c = cols.includes(m.to) ? cols.indexOf(m.to) : cols.indexOf('other');
    counts[r][c]++;
  }
  return { rows, cols, counts };
}

/** One row per kind of agent: the main agent first, then sub-agent types by how often they were used. */
export function byAgent(traces: Trace[]): AgentFigure[] {
  const rows = new Map<string, { uses: number; failed: number }>();
  for (const t of traces) {
    for (const [agent, r] of agentChecks(t)) {
      // a session always has a main agent entry, even when every step was a sub-agent's
      if (agent === MAIN && !t.steps.some((s) => s.agent === MAIN)) continue;
      const type = agentType(t, agent);
      const row = rows.get(type) ?? { uses: 0, failed: 0 };
      row.uses++;
      if (!passesAll(r)) row.failed++;
      rows.set(type, row);
    }
  }
  return [...rows]
    .map(([type, r]) => ({ type, ...r, passRate: ratio(r.uses - r.failed, r.uses) }))
    .sort((a, b) => Number(b.type === MAIN_TYPE) - Number(a.type === MAIN_TYPE) || b.uses - a.uses || a.type.localeCompare(b.type));
}

export function buildReport(traces: Trace[], results: Map<string, CheckResults>, evals: EvalsState): Report {
  const have = traces.filter((t) => results.has(t.id));
  const passing = have.filter((t) => Object.values(results.get(t.id)!).every((c) => c.pass)).length;
  const perCheck = CHECKS.map((c) => {
    const failed = have.filter((t) => !results.get(t.id)![c.id].pass).length;
    return { id: c.id, name: c.name, failed, rate: ratio(failed, traces.length) };
  });

  // a review of a session that is not loaded says nothing about these traces
  const loaded = new Set(traces.map((t) => t.id));
  const mine = Object.entries(evals.reviews).filter(([id]) => loaded.has(id)).map(([, r]) => r);
  const fails = mine.filter((r) => r.verdict === 'fail');
  const failureTypes = evals.types
    .map((t) => ({ id: t.id, name: t.name, count: fails.filter((r) => r.types.includes(t.id)).length }))
    .filter((t) => t.count > 0)
    .sort((a, b) => b.count - a.count);

  return {
    traces: traces.length,
    passAll: ratio(passing, traces.length),
    perCheck,
    reviewed: mine.filter((r) => r.verdict !== 'defer').length,
    reviewFailed: fails.length,
    failureTypes,
    hotspot: hotspot(traces, results),
    byAgent: byAgent(have),
  };
}
