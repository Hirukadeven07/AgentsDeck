import { agentIds, agentLabel, MAIN } from './agents';
import type { Step, Trace } from './types';

/**
 * Process checks: binary pass/fail rules. Each runs on one agent's steps, so a sub-agent is held to the
 * same rules as the main agent. A session fails a check when any of its agents does, at the earliest
 * failing step, so one failure means one thing to go and look at.
 */

export type CheckId = 'tool-error' | 'rejected' | 'retry-loop' | 'unfinished';
export interface CheckResult { pass: boolean; step?: number; why: string }
export interface Check {
  id: CheckId;
  name: string;
  /** The whole session: the earliest failure across its agents, named after the agent when it is a sub-agent. */
  run(t: Trace): CheckResult;
  /** One agent's steps only. */
  runFor(t: Trace, agent: string): CheckResult;
}
export type CheckResults = Record<CheckId, CheckResult>;

const REJECTION = ["The user doesn't want to proceed with this tool use", 'Permission for this action was denied'];
const INTERRUPT = '[Request interrupted by user';

/** True for a tool result the user refused, or a user step that interrupted the agent. */
export function isRejection(s: Step): boolean {
  if (s.kind === 'tool_result') return s.text.startsWith(INTERRUPT) || (s.isError && REJECTION.some((m) => s.text.includes(m)));
  return s.kind === 'user' && s.text.startsWith(INTERRUPT);
}

const label = (s: Step) => s.tool ?? 'A tool';
const pass = (why: string): CheckResult => ({ pass: true, why });
const fail = (step: number, why: string): CheckResult => ({ pass: false, step, why });
/** Each trace's steps grouped by agent, worked out once: a long session is checked agent by agent, check by check. */
const grouped = new WeakMap<Trace, Map<string, Step[]>>();
function of(t: Trace, agent: string): Step[] {
  let byAgent = grouped.get(t);
  if (!byAgent) {
    byAgent = new Map();
    for (const s of t.steps) {
      const list = byAgent.get(s.agent);
      if (list) list.push(s);
      else byAgent.set(s.agent, [s]);
    }
    grouped.set(t, byAgent);
  }
  return byAgent.get(agent) ?? [];
}

/** A tool error that is not the user saying no (that is `rejected`). */
function toolError(t: Trace, agent: string): CheckResult {
  const s = of(t, agent).find((x) => x.kind === 'tool_result' && x.isError && !isRejection(x));
  return s ? fail(s.i, `${label(s)} failed at step ${s.i + 1}.`) : pass('No tool call failed.');
}

function rejected(t: Trace, agent: string): CheckResult {
  const s = of(t, agent).find(isRejection);
  if (!s) return pass('You did not reject or interrupt anything.');
  return fail(s.i, s.kind === 'user' ? `You interrupted the agent at step ${s.i + 1}.` : `You rejected ${label(s)} at step ${s.i + 1}.`);
}

/**
 * Same tool, three times in a row, after a failure or with identical input. A call counts as a retry of a
 * failure only when that failure came back before it: calls sent together in one message are not retries.
 */
function retryLoop(t: Trace, agent: string): CheckResult {
  // an agent's calls get their own results, so its own steps hold every failure that matters here
  const failedAt = new Map<string, number>();
  for (const s of of(t, agent)) if (s.kind === 'tool_result' && s.isError && s.callId && !failedAt.has(s.callId)) failedAt.set(s.callId, s.i);
  const failedBefore = (prev: Step, s: Step) => prev.callId !== undefined && (failedAt.get(prev.callId) ?? Infinity) < s.i;
  let prev: Step | undefined;
  let streak = 0;
  for (const s of of(t, agent)) {
    if (s.kind !== 'tool_call') continue;
    const again = prev && prev.tool === s.tool && (failedBefore(prev, s) || prev.text === s.text);
    streak = again ? streak + 1 : 1;
    prev = s;
    if (streak >= 3) return fail(s.i, `${s.tool ?? 'A tool'} was retried the same way 3 times by step ${s.i + 1}.`);
  }
  return pass('No tool was retried in a loop.');
}

/** Tools a sub-agent ends with to give its result to the agent that started it, in place of a last reply. */
export const HANDBACK_TOOLS = new Set(['SubagentHandback']);

/** Anything but a reply (or, for a sub-agent, a hand-back that went through) last means the agent never got the final word. */
function unfinished(t: Trace, agent: string): CheckResult {
  const last = of(t, agent).at(-1);
  if (!last) return pass('No steps to check.');
  if (last.kind === 'assistant') return pass(agent === MAIN ? 'The session ended with a reply.' : 'It ended with a reply.');
  if (last.kind === 'tool_result' && !last.isError && last.tool && HANDBACK_TOOLS.has(last.tool)) return pass('It handed its result back.');
  const on = last.kind === 'user' ? 'your message' : last.kind === 'tool_call' ? `a ${label(last)} call` : `a ${label(last)} result`;
  return fail(last.i, agent === MAIN ? `The session ends on ${on} with no final reply, or it is still running.` : `It ends on ${on} with no final reply, or it is still running.`);
}

/** The session result: the main agent's when every agent passes, else the earliest failure, named after its agent. */
function acrossAgents(runFor: (t: Trace, agent: string) => CheckResult) {
  return (t: Trace): CheckResult => {
    let first: { r: CheckResult; agent: string } | undefined;
    for (const agent of agentIds(t)) {
      const r = runFor(t, agent);
      if (!r.pass && (!first || r.step! < first.r.step!)) first = { r, agent };
    }
    if (!first) return runFor(t, MAIN);
    return first.agent === MAIN ? first.r : { ...first.r, why: `${agentLabel(t, first.agent)}: ${first.r.why}` };
  };
}

const check = (id: CheckId, name: string, runFor: (t: Trace, agent: string) => CheckResult): Check => ({ id, name, runFor, run: acrossAgents(runFor) });

export const CHECKS: Check[] = [
  check('tool-error', 'A tool call failed', toolError),
  check('rejected', 'You rejected or stopped it', rejected),
  check('retry-loop', 'Retried the same thing 3+ times', retryLoop),
  check('unfinished', 'Ended without a final reply', unfinished),
];

export function runChecks(t: Trace): CheckResults {
  return Object.fromEntries(CHECKS.map((c) => [c.id, c.run(t)])) as CheckResults;
}

/** Each agent's own results: every check on its steps alone. */
export function agentChecks(t: Trace): Map<string, CheckResults> {
  return new Map(agentIds(t).map((agent) => [agent, Object.fromEntries(CHECKS.map((c) => [c.id, c.runFor(t, agent)])) as CheckResults]));
}

export const passesAll = (r: CheckResults) => Object.values(r).every((c) => c.pass);
