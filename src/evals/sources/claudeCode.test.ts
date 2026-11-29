import { describe, expect, it } from 'vitest';
import { TRIM } from '../types';
import { parseClaudeSession } from './claudeCode';

const SID = 's-1';
const base = { sessionId: SID, cwd: '/work/demo', gitBranch: 'main', isSidechain: false };
const jsonl = (...lines: (object | string)[]) => lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n');
const at = (sec: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, sec)).toISOString();

const user = (sec: number, content: unknown, extra: object = {}) => ({
  ...base, type: 'user', uuid: `u${sec}`, timestamp: at(sec), message: { role: 'user', content }, ...extra,
});
const assistant = (sec: number, content: unknown, extra: object = {}) => ({
  ...base, type: 'assistant', uuid: `a${sec}`, timestamp: at(sec), message: { role: 'assistant', model: 'claude-test', content }, ...extra,
});

const session = () => [
  user(1, 'list the files'),
  assistant(2, [{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'ls' } }]),
  user(3, [{ type: 'tool_result', tool_use_id: 'tu1', is_error: true, content: 'Exit code 1' }]),
  assistant(4, [{ type: 'text', text: 'It failed.' }]),
];

describe('parseClaudeSession', () => {
  it('reads prompts, replies, tool calls and results in order', () => {
    const t = parseClaudeSession(jsonl(...session()))!;
    expect(t.steps.map((s) => s.kind)).toEqual(['user', 'assistant', 'tool_call', 'tool_result', 'assistant']);
    const result = t.steps[3];
    expect(result).toMatchObject({ tool: 'Bash', isError: true, callId: 'tu1', text: 'Exit code 1', agent: 'main' });
    expect(t.steps[2].text).toBe('{"command":"ls"}');
    expect(t.id).toBe(SID);
    expect(t.project).toBe('/work/demo');
    expect(t.branch).toBe('main');
    expect(t.model).toBe('claude-test');
    expect(t.startedAt).toBe(Date.parse(at(1)));
    expect(t.endedAt).toBe(Date.parse(at(4)));
  });

  it('joins a tool result given as text blocks', () => {
    const t = parseClaudeSession(jsonl(
      user(1, 'go'),
      assistant(2, [{ type: 'tool_use', id: 'tu1', name: 'Read', input: {} }]),
      user(3, [{ type: 'tool_result', tool_use_id: 'tu1', content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }]),
    ))!;
    expect(t.steps[2].text).toBe('a\nb');
    expect(t.steps[2].isError).toBe(false);
  });

  it('uses the ai-title line as the title, else the first real prompt', () => {
    const withTitle = parseClaudeSession(jsonl({ type: 'ai-title', aiTitle: 'Fix login', sessionId: SID }, ...session()))!;
    expect(withTitle.title).toBe('Fix login');
    const without = parseClaudeSession(jsonl(
      user(1, 'This session is being continued from a previous conversation that ran out of context.'),
      user(2, 'real prompt'),
      assistant(3, 'ok'),
    ))!;
    expect(without.title).toBe('real prompt');
  });

  it('ignores unknown line types and a half-written last line', () => {
    const clean = parseClaudeSession(jsonl(...session()))!;
    const noisy = parseClaudeSession(jsonl(
      { type: 'cost-state' }, ...session().slice(0, 2), { type: 'brand-new-thing' }, ...session().slice(2), '{"type":"assistant","mess',
    ))!;
    expect(noisy.steps).toEqual(clean.steps);
  });

  it('trims long tool output and long messages', () => {
    const t = parseClaudeSession(jsonl(
      user(1, 'go'),
      assistant(2, [{ type: 'tool_use', id: 'tu1', name: 'Bash', input: {} }]),
      user(3, [{ type: 'tool_result', tool_use_id: 'tu1', content: 'x'.repeat(5000) }]),
      assistant(4, 'y'.repeat(30000)),
    ))!;
    expect(t.steps[2].text.length).toBe(TRIM.tool);
    expect(t.steps[3].text.length).toBe(TRIM.message);
  });

  it('merges sub-agent logs into the parent, ordered by time', () => {
    const sub = jsonl(
      assistant(2.5, [{ type: 'text', text: 'searching' }], { isSidechain: true, agentId: 'a1' }),
      assistant(3.5, [{ type: 'text', text: 'found' }], { isSidechain: true, agentId: 'a1' }),
    );
    const meta = JSON.stringify({ agentType: 'Explore', description: 'Find files' });
    const t = parseClaudeSession(jsonl(...session()), [{ text: sub, meta }])!;
    expect(t.steps.map((s) => s.agent)).toEqual(['main', 'main', 'main', 'a1', 'main', 'a1', 'main']);
    t.steps.forEach((s, k) => expect(s.i).toBe(k));
    expect(t.agents).toEqual([{ id: 'a1', type: 'Explore', description: 'Find files' }]);
  });

  it('merges a sub-agent log with a very large number of steps', () => {
    // one line, 200k text blocks: cheap to build, and far past what spreading into push() can take
    const block = '{"type":"text","text":"x"},';
    const content = `[${block.repeat(200_000).slice(0, -1)}]`;
    const sub = `{"type":"assistant","agentId":"big","timestamp":"${at(2)}","message":{"content":${content}}}`;
    const t = parseClaudeSession(jsonl(...session()), [{ text: sub }])!;
    expect(t.steps).toHaveLength(session().length + 1 + 200_000);
  });

  it('returns null when there is no prompt or reply', () => {
    expect(parseClaudeSession(jsonl({ type: 'mode', mode: 'x' }, { type: 'mode', mode: 'y' }))).toBeNull();
  });
});
