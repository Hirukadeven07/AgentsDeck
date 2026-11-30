import { describe, expect, it } from 'vitest';
import { mockTraces } from '../data/mock/traces';
import { trace } from './testing';
import { agentUses, RECENT } from './usage';

describe('agentUses', () => {
  const t = (id: string, start: number, subError: boolean) =>
    trace(
      [
        { kind: 'user', at: start },
        { kind: 'tool_result', tool: 'Grep', agent: `${id}-x`, isError: subError, at: start + 1 },
        { kind: 'assistant', agent: `${id}-x`, at: start + 2 },
        { kind: 'assistant', at: start + 3 },
      ],
      { id, title: `Session ${id}`, agents: [{ id: `${id}-x`, type: 'Explore', description: `Task ${id}` }] },
    );

  it('counts the main agent once per session and each sub-agent by its type', () => {
    const uses = agentUses([t('a', 10, false), t('b', 20, true)]);
    expect([...uses.keys()]).toEqual(['main', 'Explore']);
    expect(uses.get('main')).toMatchObject({ uses: 2, passed: 2 });
    const explore = uses.get('Explore')!;
    expect(explore).toMatchObject({ uses: 2, passed: 1 });
    expect(explore.recent).toEqual([
      { traceId: 'b', task: 'Task b', pass: false, at: 21 },
      { traceId: 'a', task: 'Task a', pass: true, at: 11 },
    ]);
  });

  it('keeps only the latest few', () => {
    const uses = agentUses(Array.from({ length: 8 }, (_, k) => t(`s${k}`, k * 10, false)));
    expect(uses.get('main')!.uses).toBe(8);
    expect(uses.get('main')!.recent.map((u) => u.traceId)).toEqual(['s7', 's6', 's5', 's4', 's3'].slice(0, RECENT));
  });

  it('finds the demo team’s sub-agent types in the demo sessions', () => {
    const uses = agentUses(mockTraces);
    expect(uses.get('general-purpose')!.uses).toBeGreaterThan(0);
    expect(uses.get('Explore')!.uses).toBeGreaterThan(0);
  });
});
