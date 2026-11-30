import { agentType, MAIN } from './agents';
import { agentChecks, passesAll } from './checks';
import type { Trace } from './types';

/** How a roster agent has been used in sessions: 'main' for the main agent, else a sub-agent type such as `Explore`. */

export interface AgentUseItem {
  traceId: string;
  /** The session's title for the main agent, a sub-agent's own task otherwise. */
  task: string;
  /** Passed every check on its own steps. */
  pass: boolean;
  at: number;
}

export interface AgentUse {
  uses: number;
  passed: number;
  /** The latest few, newest first. */
  recent: AgentUseItem[];
}

export const RECENT = 5;

/** Each agent's uses across the sessions, keyed by what session logs call it. */
export function agentUses(traces: Trace[]): Map<string, AgentUse> {
  const all = new Map<string, AgentUseItem[]>();
  for (const t of traces) {
    for (const [agent, results] of agentChecks(t)) {
      const first = t.steps.find((s) => s.agent === agent);
      // every trace lists a main agent, even one whose steps were all a sub-agent's
      if (!first) continue;
      const key = agent === MAIN ? MAIN : agentType(t, agent);
      const task = agent === MAIN ? t.title : (t.agents.find((a) => a.id === agent)?.description ?? t.title);
      const list = all.get(key) ?? [];
      list.push({ traceId: t.id, task, pass: passesAll(results), at: first.at });
      all.set(key, list);
    }
  }
  return new Map(
    [...all].map(([key, list]) => [
      key,
      { uses: list.length, passed: list.filter((u) => u.pass).length, recent: [...list].sort((a, b) => b.at - a.at).slice(0, RECENT) },
    ]),
  );
}
