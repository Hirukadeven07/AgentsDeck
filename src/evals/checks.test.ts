import { describe, expect, it } from 'vitest';
import { CHECKS, isRejection, runChecks, type CheckId } from './checks';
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
  it('ignores rejections and sub-agent errors', () => {
    const r = run('tool-error', trace([
      { kind: 'tool_result', isError: true, text: REJECT },
      { kind: 'tool_result', agent: 'a1', isError: true, text: 'boom' },
    ]));
    expect(r.pass).toBe(true);
    expect(r.why).not.toBe('');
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

describe('subagent-failed', () => {
  it('fails on a sub-agent error', () => {
    const r = run('subagent-failed', trace([{ kind: 'tool_result', agent: 'a1', isError: true, text: 'x' }]));
    expect(r.pass).toBe(false);
    expect(r.step).toBe(0);
    expect(r.why).not.toBe('');
  });
  it('passes on a clean sub-agent', () => {
    const r = run('subagent-failed', trace([{ kind: 'tool_result', agent: 'a1', text: 'ok' }]));
    expect(r.pass).toBe(true);
  });
});

describe('runChecks', () => {
  it('returns all five ids', () => {
    const r = runChecks(trace([{ kind: 'assistant' }]));
    expect(Object.keys(r).sort()).toEqual(['rejected', 'retry-loop', 'subagent-failed', 'tool-error', 'unfinished']);
  });
});
