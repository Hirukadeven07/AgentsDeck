import { describe, expect, it } from 'vitest';
import { agentChecks, CHECKS, isRejection, passesAll, runChecks, type CheckId } from './checks';
import { trace } from './testing';

const run = (id: CheckId, t: ReturnType<typeof trace>) => CHECKS.find((c) => c.id === id)!.run(t);
const REJECT = "The user doesn't want to proceed with this tool use. The tool use was rejected.";

describe('tool-error', () => {
  it('fails on a main tool_result error at its index', () => {
    const r = run('tool-error', trace([
      { kind: 'tool_call', tool: 'Bash', callId: 'a' },
      { kind: 'tool_result', tool: 'Bash', callId: 'a', isError: true, text: 'Exit code 1' },
    ]));
    expect(r.pass).toBe(false);
    expect(r.step).toBe(1);
    expect(r.why).toContain('at step 2.');
  });
  it('ignores rejections', () => {
    const r = run('tool-error', trace([{ kind: 'tool_result', isError: true, text: REJECT }]));
    expect(r.pass).toBe(true);
    expect(r.why).not.toBe('');
  });
  it('fails on a sub-agent error and names the sub-agent', () => {
    const r = run('tool-error', trace(
      [{ kind: 'assistant' }, { kind: 'tool_result', tool: 'Grep', agent: 'a1', isError: true, text: 'boom' }],
      { agents: [{ id: 'a1', type: 'Explore', description: 'Find the auth code' }] },
    ));
    expect(r).toEqual({ pass: false, step: 1, why: 'Explore · Find the auth code: Grep failed at step 2.' });
  });
  it('reports the earliest failure across agents', () => {
    const r = run('tool-error', trace([
      { kind: 'tool_result', tool: 'Grep', agent: 'a1', isError: true },
      { kind: 'tool_result', tool: 'Bash', isError: true },
    ]));
    expect(r.step).toBe(0);
    expect(r.why).toBe('Sub-agent: Grep failed at step 1.');
  });
});

describe('rejected', () => {
  it('fails on a rejection result', () => {
    const r = run('rejected', trace([{ kind: 'user' }, { kind: 'tool_result', isError: true, text: REJECT }]));
    expect(r.pass).toBe(false);
    expect(r.step).toBe(1);
    expect(r.why).not.toBe('');
  });
  it('fails on a permission denial', () => {
    const r = run('rejected', trace([{ kind: 'tool_result', isError: true, text: 'Permission for this action was denied.' }]));
    expect(r.pass).toBe(false);
    expect(r.step).toBe(0);
  });
  it('fails on interrupts', () => {
    for (const text of ['[Request interrupted by user]', '[Request interrupted by user for tool use]']) {
      const r = run('rejected', trace([{ kind: 'assistant' }, { kind: 'user', text }]));
      expect(r.pass).toBe(false);
      expect(r.step).toBe(1);
    }
  });
  it('fails on a tool_result that is an interrupt', () => {
    const r = run('rejected', trace([{ kind: 'tool_result', isError: true, text: '[Request interrupted by user for tool use]' }]));
    expect(r.pass).toBe(false);
    expect(r.step).toBe(0);
  });
  it('passes on a clean session', () => {
    const r = run('rejected', trace([{ kind: 'user', text: 'hi' }, { kind: 'assistant' }]));
    expect(r.pass).toBe(true);
    expect(r.why).not.toBe('');
  });
  it('isRejection ignores a non-error mentioning the phrase', () => {
    expect(isRejection(trace([{ kind: 'tool_result', isError: false, text: REJECT }]).steps[0])).toBe(false);
  });
});

describe('retry-loop', () => {
  it('fails at the third call after errored results', () => {
    const steps = [];
    for (const id of ['a', 'b', 'c']) {
      steps.push({ kind: 'tool_call' as const, tool: 'Bash', callId: id, text: `{"command":"x${id}"}` });
      steps.push({ kind: 'tool_result' as const, tool: 'Bash', callId: id, isError: true, text: 'fail' });
    }
    const r = run('retry-loop', trace(steps));
    expect(r.pass).toBe(false);
    expect(r.step).toBe(4);
    expect(r.why).not.toBe('');
  });
  it('fails on three identical Read calls', () => {
    const r = run('retry-loop', trace([
      { kind: 'tool_call', tool: 'Read', callId: 'a', text: '{"p":1}' },
      { kind: 'tool_call', tool: 'Read', callId: 'b', text: '{"p":1}' },
      { kind: 'tool_call', tool: 'Read', callId: 'c', text: '{"p":1}' },
    ]));
    expect(r.pass).toBe(false);
    expect(r.step).toBe(2);
  });
  it('passes when the tool changes', () => {
    const r = run('retry-loop', trace([
      { kind: 'tool_call', tool: 'Bash', callId: 'a', text: '{}' },
      { kind: 'tool_call', tool: 'Edit', callId: 'b', text: '{}' },
      { kind: 'tool_call', tool: 'Bash', callId: 'c', text: '{}' },
    ]));
    expect(r.pass).toBe(true);
    expect(r.why).not.toBe('');
  });
  it('passes on parallel calls in one message that all failed', () => {
    // the calls go out together, so none of them is a retry of an earlier failure
    const calls = ['a', 'b', 'c'].map((id) => ({ kind: 'tool_call' as const, tool: 'Bash', callId: id, text: `{"command":"x${id}"}` }));
    const results = ['a', 'b', 'c'].map((id) => ({ kind: 'tool_result' as const, tool: 'Bash', callId: id, isError: true, text: 'fail' }));
    expect(run('retry-loop', trace([...calls, ...results])).pass).toBe(true);
  });
  it('passes on two retries', () => {
    const r = run('retry-loop', trace([
      { kind: 'tool_call', tool: 'Read', callId: 'a', text: '{"p":1}' },
      { kind: 'tool_call', tool: 'Read', callId: 'b', text: '{"p":1}' },
    ]));
    expect(r.pass).toBe(true);
  });
});

describe('unfinished', () => {
  it('fails when the last main step is a tool_call', () => {
    const r = run('unfinished', trace([{ kind: 'user' }, { kind: 'tool_call', tool: 'Bash' }]));
    expect(r.pass).toBe(false);
    expect(r.step).toBe(1);
    expect(r.why).toContain('still running');
  });
  it('fails when it ends on a tool_result', () => {
    const r = run('unfinished', trace([{ kind: 'tool_call', tool: 'Bash' }, { kind: 'tool_result', tool: 'Bash' }]));
    expect(r.pass).toBe(false);
    expect(r.step).toBe(1);
    expect(r.why).toContain('still running');
    expect(r.why).toContain('Bash result');
  });
  it('fails when it ends on a user step or an interrupt', () => {
    for (const text of ['please do it', '[Request interrupted by user]']) {
      const r = run('unfinished', trace([{ kind: 'assistant' }, { kind: 'user', text }]));
      expect(r.pass).toBe(false);
      expect(r.step).toBe(1);
      expect(r.why).toContain('still running');
    }
  });
  it('passes with a neutral reason when there are no main steps', () => {
    for (const t of [trace([]), trace([{ kind: 'assistant', agent: 'a1' }])]) {
      const r = run('unfinished', t);
      expect(r.pass).toBe(true);
      expect(r.why).toBe('No steps to check.');
    }
  });
  it('passes when it ends in an assistant step', () => {
    const r = run('unfinished', trace([{ kind: 'user' }, { kind: 'assistant', text: 'done' }]));
    expect(r.pass).toBe(true);
    expect(r.why).not.toBe('');
  });
});

describe('sub-agents', () => {
  it('fails unfinished when a sub-agent never replied', () => {
    const r = run('unfinished', trace([
      { kind: 'user' },
      { kind: 'tool_call', tool: 'Bash', agent: 'a1' },
      { kind: 'assistant', text: 'done' },
    ]));
    expect(r.pass).toBe(false);
    expect(r.step).toBe(1);
    expect(r.why).toBe('Sub-agent: It ends on a Bash call with no final reply, or it is still running.');
  });
  it('passes unfinished when a sub-agent ends by handing its result back', () => {
    const handback = (isError: boolean) => trace([
      { kind: 'tool_call', tool: 'SubagentHandback', agent: 'a1', callId: 'h' },
      { kind: 'tool_result', tool: 'SubagentHandback', agent: 'a1', callId: 'h', isError },
    ]);
    expect(run('unfinished', handback(false)).pass).toBe(true);
    expect(run('unfinished', handback(true)).pass).toBe(false);
  });
  it('fails retry-loop inside a sub-agent', () => {
    const calls = ['a', 'b', 'c'].map((id) => ({ kind: 'tool_call' as const, tool: 'Read', agent: 'a1', callId: id, text: '{"p":1}' }));
    expect(run('retry-loop', trace(calls)).step).toBe(2);
  });
  it('agentChecks gives each agent its own results', () => {
    const t = trace([
      { kind: 'user' },
      { kind: 'tool_result', tool: 'Bash', agent: 'a1', isError: true },
      { kind: 'assistant', agent: 'a1' },
      { kind: 'assistant' },
    ]);
    const r = agentChecks(t);
    expect([...r.keys()]).toEqual(['main', 'a1']);
    expect(passesAll(r.get('main')!)).toBe(true);
    expect(r.get('a1')!['tool-error'].step).toBe(1);
    expect(passesAll(r.get('a1')!)).toBe(false);
  });
});

describe('runChecks', () => {
  it('returns all four ids', () => {
    const r = runChecks(trace([{ kind: 'assistant' }]));
    expect(Object.keys(r).sort()).toEqual(['rejected', 'retry-loop', 'tool-error', 'unfinished']);
  });
});
