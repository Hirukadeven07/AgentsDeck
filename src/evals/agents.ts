import type { Trace } from './types';

/** The agents in a trace and the names people read for them. `main` is the main agent; every other id is a sub-agent. */

export const MAIN = 'main';
export const MAIN_TYPE = 'Main agent';

/** Every agent in the trace: the main agent first, then each sub-agent in the order it was found. */
export function agentIds(t: Trace): string[] {
  const ids = new Set([MAIN, ...t.agents.map((a) => a.id)]);
  for (const s of t.steps) ids.add(s.agent);
  return [...ids];
}

/** The kind of agent: `Main agent`, or a sub-agent's type such as `Explore`. Groups runs in the By agent figures. */
export function agentType(t: Trace, id: string): string {
  if (id === MAIN) return MAIN_TYPE;
  return t.agents.find((a) => a.id === id)?.type ?? 'Sub-agent';
}

/** The agent and its task, such as `Explore · Find the auth code`. */
export function agentLabel(t: Trace, id: string): string {
  const type = agentType(t, id);
  if (id === MAIN) return type;
  const task = t.agents.find((a) => a.id === id)?.description;
  return task ? `${type} · ${task}` : type;
}
