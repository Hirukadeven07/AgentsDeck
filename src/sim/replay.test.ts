import { describe, expect, it } from 'vitest';
import { mockData } from '../data/mock';
import { mockTraces } from '../data/mock/traces';
import { trace } from '../evals/testing';
import { planReplay, Replay, replayId, stationOf } from './replay';
import { Simulation } from './simulation';

/** Plays a session to its end, noting who was on the floor at each moment. */
function play(t: ReturnType<typeof trace>) {
  const replay = new Replay(planReplay(t, mockData.skills));
  const sim = new Simulation(mockData, replay);
  const seen: string[][] = [];
  for (let k = 0; k < 4000 && !replay.finished; k++) {
    sim.step(0.5);
    const ids = sim.agents.map((a) => a.id);
    if (seen.at(-1)?.join() !== ids.join()) seen.push(ids);
  }
  return { sim, replay, seen };
}

describe('stationOf', () => {
  it('sends each tool to the room that does that work', () => {
    expect(['Read', 'Grep', 'Edit', 'Bash', 'WebFetch', 'mcp__github__get', 'TodoWrite', 'Agent', 'Task', 'SubagentHandback', 'Mystery'].map((t) => stationOf(t))).toEqual([
      'archive', 'archive', 'editor', 'terminal', 'web', 'web', 'planning', 'dispatch', 'dispatch', 'dispatch', 'terminal',
    ]);
    expect(stationOf('Skill', { ...mockData.skills.memory })).toBe('stateful');
    expect(stationOf('Skill')).toBe('stateless');
  });
});

describe('planReplay', () => {
  const t = mockTraces.find((x) => x.id === 'demo-10')!;
  const plan = planReplay(t, mockData.skills);

  it('makes one floor agent per agent in the session, the sub-agent named by its type and task', () => {
    expect(plan.agents.map((a) => [a.id, a.name, a.task])).toEqual([
      ['replay:main', 'Main agent', 'Find why the webhook fires twice'],
      ['replay:agent-c1', 'Explore', 'Trace webhook delivery code'],
    ]);
  });

  it('turns each tool call into a step at its station, and ends a sub-agent with a hand-back at dispatch', () => {
    expect(plan.agents[0].steps.map((s) => [s.station, s.text])).toEqual([
      ['dispatch', 'Task Trace webhook delivery code'],
      ['editor', 'Edit deliver.ts'],
      ['terminal', 'Bash npm test -- hooks'],
    ]);
    expect(plan.agents[1].steps.map((s) => s.station)).toEqual(['archive', 'archive', 'dispatch']);
    expect(plan.spawnAt.get('replay:agent-c1')).toBe(1);
  });

  it('marks the call whose result failed a check', () => {
    const failing = planReplay(mockTraces.find((x) => x.id === 'demo-13')!, mockData.skills);
    expect(failing.agents[0].steps.filter((s) => s.bad).map((s) => s.text)).toEqual(['Bash npm test -- money']);
  });
});

describe('Replay', () => {
  it('plays a session once: the sub-agent arrives with its call, hands back and leaves, the main agent finishes', () => {
    const { sim, replay, seen } = play(mockTraces.find((x) => x.id === 'demo-10')!);
    expect(replay.finished).toBe(true);
    // its Task call is the first tool call, so the sub-agent comes on at once
    expect(seen).toEqual([['replay:main', 'replay:agent-c1'], ['replay:main']]);
    const main = sim.agents[0];
    expect(main.idx).toBe(main.steps.length - 1);
    // the reply comes after the last step is done, so it is the newest line
    expect(main.log[0].text).toMatch(/^Reply: Retries were stacked in two places/);
  });

  it('keeps sub-agents that ran together on the floor together', () => {
    const t = trace(
      [
        { kind: 'user', text: 'go' },
        { kind: 'tool_call', tool: 'Agent', callId: 'c1', text: '{"description":"one"}' },
        { kind: 'tool_call', tool: 'Agent', callId: 'c2', text: '{"description":"two"}' },
        { kind: 'tool_call', tool: 'Read', agent: 'x1', callId: 'r1', text: '{}' },
        { kind: 'tool_call', tool: 'Read', agent: 'x2', callId: 'r2', text: '{}' },
        { kind: 'assistant', agent: 'x1', text: 'one done' },
        { kind: 'assistant', agent: 'x2', text: 'two done' },
        { kind: 'assistant', text: 'all done' },
      ],
      { agents: [{ id: 'x1', type: 'Explore', callId: 'c1', parent: 'main' }, { id: 'x2', type: 'Plan', callId: 'c2', parent: 'main' }] },
    );
    const { replay, seen } = play(t);
    expect(replay.finished).toBe(true);
    expect(seen).toContainEqual([replayId('main'), replayId('x1'), replayId('x2')]);
    expect(seen.at(-1)).toEqual([replayId('main')]);
  });

  it('brings on a sub-agent with no known call at its first step, and finishes a session of talk only', () => {
    const t = trace(
      [{ kind: 'user', text: 'hi' }, { kind: 'assistant', agent: 'x1', text: 'thinking' }, { kind: 'assistant', text: 'hello' }],
      { agents: [{ id: 'x1', type: 'Explore' }] },
    );
    const { replay, seen } = play(t);
    expect(replay.finished).toBe(true);
    expect(seen).toContainEqual([replayId('main'), replayId('x1')]);
    expect(seen.at(-1)).toEqual([replayId('main')]);
  });
});
