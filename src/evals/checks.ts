import type { Step, Trace } from './types';

/**
 * Process checks: binary pass/fail rules on one session. Each reports only the first
 * failing step, so one failure means one thing to go and look at.
 */

export type CheckId = 'tool-error' | 'rejected' | 'retry-loop' | 'unfinished' | 'subagent-failed';
export interface CheckResult { pass: boolean; step?: number; why: string }
export interface Check { id: CheckId; name: string; run(t: Trace): CheckResult }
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

/** A main-agent tool error that is not the user saying no (that is `rejected`). */
function toolError(t: Trace): CheckResult {
  const s = t.steps.find((x) => x.kind === 'tool_result' && x.agent === 'main' && x.isError && !isRejection(x));
  return s ? fail(s.i, `${label(s)} failed at step ${s.i + 1}.`) : pass('No tool call failed.');
}

function rejected(t: Trace): CheckResult {
  const s = t.steps.find(isRejection);
  if (!s) return pass('You did not reject or interrupt anything.');
  return fail(s.i, s.kind === 'user' ? `You interrupted the agent at step ${s.i + 1}.` : `You rejected ${label(s)} at step ${s.i + 1}.`);
}

/**
 * Same tool, three times in a row, after a failure or with identical input. A call counts as a retry of a
 * failure only when that failure came back before it: calls sent together in one message are not retries.
 */
function retryLoop(t: Trace): CheckResult {
  const failedAt = new Map<string, number>();
  for (const s of t.steps) if (s.kind === 'tool_result' && s.isError && s.callId && !failedAt.has(s.callId)) failedAt.set(s.callId, s.i);
  const failedBefore = (prev: Step, s: Step) => prev.callId !== undefined && (failedAt.get(prev.callId) ?? Infinity) < s.i;
  const agents = new Set(t.steps.map((s) => s.agent));
  let first: { step: number; tool?: string } | undefined;
  for (const agent of agents) {
    let prev: Step | undefined;
    let streak = 0;
    for (const s of t.steps) {
      if (s.agent !== agent || s.kind !== 'tool_call') continue;
      const again = prev && prev.tool === s.tool && (failedBefore(prev, s) || prev.text === s.text);
      streak = again ? streak + 1 : 1;
      prev = s;
      if (streak >= 3) {
        if (!first || s.i < first.step) first = { step: s.i, tool: s.tool };
        break;
      }
    }
  }
  return first
    ? fail(first.step, `${first.tool ?? 'A tool'} was retried the same way 3 times by step ${first.step + 1}.`)
    : pass('No tool was retried in a loop.');
}

/** Anything but an assistant reply last means the agent never got the final word. */
function unfinished(t: Trace): CheckResult {
  const last = t.steps.filter((s) => s.agent === 'main').at(-1);
  if (!last) return pass('No steps to check.');
  if (last.kind === 'assistant') return pass('The session ended with a reply.');
  const on = last.kind === 'user' ? 'your message' : last.kind === 'tool_call' ? `a ${label(last)} call` : `a ${label(last)} result`;
  return fail(last.i, `The session ends on ${on} with no final reply, or it is still running.`);
}

function subagentFailed(t: Trace): CheckResult {
  const s = t.steps.find((x) => x.kind === 'tool_result' && x.agent !== 'main' && x.isError);
  return s ? fail(s.i, `Sub-agent ${s.agent} hit an error at step ${s.i + 1}.`) : pass('No sub-agent hit an error.');
}

export const CHECKS: Check[] = [
  { id: 'tool-error', name: 'A tool call failed', run: toolError },
  { id: 'rejected', name: 'You rejected or stopped it', run: rejected },
  { id: 'retry-loop', name: 'Retried the same thing 3+ times', run: retryLoop },
  { id: 'unfinished', name: 'Ended without a final reply', run: unfinished },
  { id: 'subagent-failed', name: 'A sub-agent hit an error', run: subagentFailed },
];

export function runChecks(t: Trace): CheckResults {
  return Object.fromEntries(CHECKS.map((c) => [c.id, c.run(t)])) as CheckResults;
}
