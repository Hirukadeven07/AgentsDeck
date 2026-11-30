import { describe, expect, it } from 'vitest';
import { runChecks } from '../checks';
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
    expect(t.agents).toEqual([{ id: 'a1', type: 'Explore', description: 'Find files', parent: 'main' }]);
  });

  describe('who started each sub-agent', () => {
    const spawn = (sec: number, id: string, input: object) => assistant(sec, [{ type: 'tool_use', id, name: 'Agent', input }]);
    const sub = (sec: number, agentId: string, content: unknown) => assistant(sec, content, { isSidechain: true, agentId });

    it('links a sub-agent to its call through the meta toolUseId', () => {
      const main = jsonl(user(1, 'go'), spawn(2, 'tu9', { description: 'Find files', subagent_type: 'Explore' }), assistant(9, 'done'));
      const t = parseClaudeSession(main, [{ text: jsonl(sub(3, 'a1', 'found')), meta: JSON.stringify({ agentType: 'Explore', toolUseId: 'tu9' }) }])!;
      expect(t.agents).toEqual([{ id: 'a1', type: 'Explore', description: 'Find files', parent: 'main', callId: 'tu9' }]);
    });

    it('falls back to the agentId on the call result, and takes type and task from the call', () => {
      const main = jsonl(
        user(1, 'go'),
        spawn(2, 'tu9', { description: 'Plan it', subagent_type: 'Plan' }),
        user(8, [{ type: 'tool_result', tool_use_id: 'tu9', content: 'ok' }], { toolUseResult: { agentId: 'a1', status: 'completed' } }),
      );
      const t = parseClaudeSession(main, [{ text: jsonl(sub(3, 'a1', 'planning')) }])!;
      expect(t.agents).toEqual([{ id: 'a1', type: 'Plan', description: 'Plan it', parent: 'main', callId: 'tu9' }]);
    });

    it('names a sub-agent as the parent of one it started', () => {
      const main = jsonl(user(1, 'go'), spawn(2, 'tu1', { description: 'Outer' }), assistant(9, 'done'));
      const outer = jsonl(sub(3, 'a1', [{ type: 'tool_use', id: 'tu2', name: 'Agent', input: { description: 'Inner' } }]), sub(6, 'a1', 'ok'));
      const inner = jsonl(sub(4, 'a2', 'inner work'));
      const t = parseClaudeSession(main, [
        { text: outer, meta: JSON.stringify({ toolUseId: 'tu1' }) },
        { text: inner, meta: JSON.stringify({ toolUseId: 'tu2' }) },
      ])!;
      expect(t.agents.map((a) => [a.id, a.parent, a.description])).toEqual([['a1', 'main', 'Outer'], ['a2', 'a1', 'Inner']]);
    });
  });

  describe('Claude Code text that is not your prompt', () => {
    // anonymised from real logs
    const caveat = user(1, 'Caveat: The messages below were generated by the user while running local commands. DO NOT respond to these messages.', { isMeta: true });
    const clear = user(2, '<command-name>/clear</command-name>\n            <command-message>clear</command-message>\n            <command-args></command-args>');
    const stdout = user(3, '<local-command-stdout></local-command-stdout>');
    const reminder = user(4, [
      { type: 'text', text: '<system-reminder>\nThe user opened the file src/app.ts in the IDE.\n</system-reminder>' },
      { type: 'text', text: 'fix the login bug' },
    ]);
    const skillBody = user(5, [{ type: 'text', text: 'Base directory for this skill: /home/me/.claude/skills/pr' }], { isMeta: true });
    const reply = assistant(6, [{ type: 'text', text: 'Fixed it.' }]);

    it('takes the title from the real prompt', () => {
      const t = parseClaudeSession(jsonl(caveat, clear, stdout, reminder, skillBody, reply))!;
      expect(t.title).toBe('fix the login bug');
      expect(t.steps.map((s) => [s.kind, s.text])).toEqual([
        ['user', 'fix the login bug'],
        ['assistant', 'Fixed it.'],
      ]);
    });

    it('skips a caveat with no isMeta flag, as older logs write it', () => {
      const old = user(1, 'Caveat: The messages below were generated by the user while running local commands.');
      expect(parseClaudeSession(jsonl(old, user(2, 'real prompt'), assistant(3, 'ok')))!.title).toBe('real prompt');
    });

    it('keeps a real prompt that happens to start with "Caveat:"', () => {
      const t = parseClaudeSession(jsonl(user(1, 'Caveat: this must stay backwards compatible. Add a v2 route.'), assistant(2, 'Done.')))!;
      expect(t.title).toBe('Caveat: this must stay backwards compatible. Add a v2 route.');
      expect(t.steps[0]!.kind).toBe('user');
    });

    it("skips Claude Code's ! shell-mode input and output", () => {
      const bash = [user(3, '<bash-input>ls</bash-input>'), user(4, '<bash-stdout>a.txt</bash-stdout><bash-stderr></bash-stderr>')];
      const t = parseClaudeSession(jsonl(user(1, 'list files'), assistant(2, 'Sure.'), ...bash))!;
      expect(t.steps.map((s) => s.kind)).toEqual(['user', 'assistant']);
    });

    it('names a session with no title line and no real prompt "Untitled session"', () => {
      const t = parseClaudeSession(jsonl(user(1, '<command-name>/review</command-name>'), assistant(2, 'Reviewing.')))!;
      expect(t.title).toBe('Untitled session');
    });

    it('passes `unfinished` when the session ends on an /exit echo after a reply', () => {
      const exit = [
        user(7, 'Caveat: The messages below were generated by the user while running local commands.', { isMeta: true }),
        user(8, '<command-name>/exit</command-name>\n            <command-message>exit</command-message>\n            <command-args></command-args>'),
        user(9, '<local-command-stdout>Bye!</local-command-stdout>'),
        user(10, '<local-command-stderr>warning</local-command-stderr>'),
      ];
      const t = parseClaudeSession(jsonl(reminder, reply, ...exit))!;
      expect(runChecks(t).unfinished.pass).toBe(true);
    });
  });

  it('merges a sub-agent log with a very large number of steps', () => {
    // one line, 200k text blocks: cheap to build, and far past what spreading into push() can take
    const block = '{"type":"text","text":"x"},';
    const content = `[${block.repeat(200_000).slice(0, -1)}]`;
    const sub = `{"type":"assistant","agentId":"big","timestamp":"${at(2)}","message":{"content":${content}}}`;
    const t = parseClaudeSession(jsonl(...session()), [{ text: sub }])!;
    expect(t.steps).toHaveLength(session().length + 1 + 200_000);
  });

  it('takes the id from the file name when the log names no session', () => {
    const anon = (sec: number, type: string, content: string) => ({ type, timestamp: at(sec), message: { content } });
    const t = parseClaudeSession(jsonl(anon(1, 'user', 'hi'), anon(2, 'assistant', 'hello')), [], 'file-uuid')!;
    expect(t.id).toBe('file-uuid');
    expect(parseClaudeSession(jsonl(...session()), [], 'file-uuid')!.id).toBe(SID);
  });

  it('returns null when there is no prompt or reply', () => {
    expect(parseClaudeSession(jsonl({ type: 'mode', mode: 'x' }, { type: 'mode', mode: 'y' }))).toBeNull();
  });
});
