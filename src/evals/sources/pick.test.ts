import { describe, expect, it } from 'vitest';
import { MAX_BYTES, MAX_SESSIONS, groupSessions, type PickedLog } from './pick';
import { parseGroups } from './load';

const log = (path: string, size = 10, lastModified = 0, text = ''): PickedLog => ({
  webkitRelativePath: path,
  size,
  lastModified,
  text: async () => text,
});

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

describe('groupSessions', () => {
  it('finds session files wherever the picked folder starts', () => {
    const { groups } = groupSessions([
      log(`.claude/projects/C--app/${id(1)}.jsonl`),
      log(`projects/C--app/${id(2)}.jsonl`),
      log(`${id(3)}.jsonl`),
      log('.claude/settings.json'),
      log('.claude/projects/C--app/memory/MEMORY.md'),
    ]);
    expect(groups.map((g) => g.id).sort()).toEqual([id(1), id(2), id(3)]);
  });

  it('attaches sub-agent logs and metas to their session', () => {
    const { groups } = groupSessions([
      log(`projects/C--app/${id(1)}.jsonl`),
      log(`projects/C--app/${id(1)}/subagents/agent-a1.jsonl`),
      log(`projects/C--app/${id(1)}/subagents/agent-a1.meta.json`),
      log(`projects/C--app/${id(9)}/subagents/agent-b1.jsonl`),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].id).toBe(id(1));
    expect(groups[0].subagents).toHaveLength(1);
    expect(groups[0].subagents[0].log.webkitRelativePath).toMatch(/agent-a1\.jsonl$/);
    expect(groups[0].subagents[0].meta?.webkitRelativePath).toMatch(/agent-a1\.meta\.json$/);
  });

  it('keeps the newest 500 and skips files over 50 MB', () => {
    const files = Array.from({ length: MAX_SESSIONS + 2 }, (_, n) => log(`p/${id(n)}.jsonl`, 10, n));
    files.push(log(`p/${id(9999)}.jsonl`, MAX_BYTES + 1, 5000));
    const { groups, skipped } = groupSessions(files);
    expect(groups).toHaveLength(MAX_SESSIONS);
    expect(groups.map((g) => g.main.lastModified)).toEqual(
      [...groups.map((g) => g.main.lastModified)].sort((a, b) => b - a),
    );
    expect(groups[0].main.lastModified).toBe(MAX_SESSIONS + 1);
    expect(skipped).toEqual({ tooBig: 1, overCap: 2, unreadable: 0 });
  });
});

describe('parseGroups', () => {
  it('reports progress and drops sessions with nothing in them', async () => {
    const line = (type: string, content: string) =>
      JSON.stringify({ type, timestamp: '2026-01-01T00:00:00Z', sessionId: 's', message: { content } });
    const text = `${line('user', 'hi')}\n${line('assistant', 'hello')}\n`;
    const groups = groupSessions([log(`p/${id(1)}.jsonl`, 10, 2, text), log(`p/${id(2)}.jsonl`, 10, 1, '')]).groups;
    const seen: { done: number; total: number }[] = [];
    const { traces } = await parseGroups(groups, (p) => seen.push(p));
    expect(traces).toHaveLength(1);
    expect(seen[0]).toEqual({ done: 0, total: 2 });
    expect(seen[seen.length - 1]).toEqual({ done: 2, total: 2 });
  });

  it('skips and counts a session that cannot be read, and still loads the rest', async () => {
    const line = (type: string, content: string) =>
      JSON.stringify({ type, timestamp: '2026-01-01T00:00:00Z', sessionId: 's', message: { content } });
    const text = `${line('user', 'hi')}
${line('assistant', 'hello')}
`;
    const busy: PickedLog = { ...log(`p/${id(2)}.jsonl`, 10, 1), text: () => Promise.reject(new Error('NotReadableError')) };
    const groups = groupSessions([log(`p/${id(1)}.jsonl`, 10, 2, text), busy, log(`p/${id(3)}.jsonl`, 10, 0, text)]).groups;
    const seen: { done: number; total: number }[] = [];
    const { traces, unreadable } = await parseGroups(groups, (p) => seen.push(p));
    expect(traces).toHaveLength(2);
    expect(unreadable).toBe(1);
    expect(seen[seen.length - 1]).toEqual({ done: 3, total: 3 });
  });

  it('skips and counts a session whose sub-agent log cannot be read', async () => {
    const line = (type: string, content: string) =>
      JSON.stringify({ type, timestamp: '2026-01-01T00:00:00Z', sessionId: 's', message: { content } });
    const text = `${line('user', 'hi')}
${line('assistant', 'hello')}
`;
    const busySub: PickedLog = { ...log(`p/${id(1)}/subagents/agent-a1.jsonl`), text: () => Promise.reject(new Error('gone')) };
    const groups = groupSessions([log(`p/${id(1)}.jsonl`, 10, 2, text), busySub, log(`p/${id(2)}.jsonl`, 10, 1, text)]).groups;
    const { traces, unreadable } = await parseGroups(groups);
    expect(traces).toHaveLength(1);
    expect(unreadable).toBe(1);
  });

  it('reports no progress steps beyond the start for an empty pick', async () => {
    const seen: { done: number; total: number }[] = [];
    await parseGroups([], (p) => seen.push(p));
    expect(seen).toEqual([{ done: 0, total: 0 }]);
  });
});
