import { describe, expect, it } from 'vitest';
import { mockData } from '../data/mock';
import type { FloorAgent, StationId } from '../data/types';
import { STATIONS } from '../world/floor';
import { Simulation, type Driver } from './simulation';

describe('Simulation', () => {
  it('puts every floor agent on the floor, mid-task, after warming up', () => {
    const sim = new Simulation(mockData);
    expect(sim.agents.map((a) => a.id)).toEqual(mockData.floorAgents.map((a) => a.id));
    expect(sim.t).toBeGreaterThan(0);
    for (const a of sim.agents) {
      expect(a.idx).toBeGreaterThanOrEqual(0);
      expect(a.idx).toBeLessThan(a.steps.length);
      expect(a.log.length).toBeGreaterThan(0);
    }
  });

  it('never seats two agents in the same seat', () => {
    const sim = new Simulation(mockData);
    for (let i = 0; i < 600; i++) {
      sim.step(0.5);
      const taken = sim.agents.filter((a) => a.seat.i >= 0).map((a) => `${a.seat.st}:${a.seat.i}`);
      expect(new Set(taken).size).toBe(taken.length);
    }
  });

  it('only gives out seats that exist in the room', () => {
    const sim = new Simulation(mockData);
    for (let i = 0; i < 300; i++) {
      sim.step(0.5);
      for (const a of sim.agents) expect(a.seat.i).toBeLessThan(STATIONS[a.seat.st].seats.length);
    }
  });

  it('counts a skill call each time an agent starts using it', () => {
    const sim = new Simulation(mockData);
    const start = { ...sim.calls };
    const starts: Record<string, number> = {};
    const before = new Map(sim.agents.map((a) => [a.id, a.log[0]]));
    for (let i = 0; i < 400; i++) {
      sim.step(0.25);
      for (const a of sim.agents) {
        // a new log entry for a skill means the agent just started it
        const top = a.log[0];
        if (top !== before.get(a.id) && top.tool && mockData.skills[top.tool]) starts[top.tool] = (starts[top.tool] ?? 0) + 1;
        before.set(a.id, top);
      }
    }
    for (const id of Object.keys(mockData.skills)) expect(sim.calls[id] - start[id]).toBe(starts[id] ?? 0);
    expect(Object.values(starts).reduce((s, n) => s + n, 0)).toBeGreaterThan(0);
  });

  it('logs "Task complete" when an agent loops back to its first step', () => {
    const sim = new Simulation(mockData);
    sim.step(600);
    expect(sim.agents.some((a) => a.log.some((l) => l.k === 'done'))).toBe(true);
  });

  it('keeps each agent log to the latest 40 entries, newest first', () => {
    const sim = new Simulation(mockData);
    sim.step(1200);
    for (const a of sim.agents) {
      expect(a.log.length).toBeLessThanOrEqual(40);
      for (let i = 1; i < a.log.length; i++) expect(a.log[i - 1].t).toBeGreaterThanOrEqual(a.log[i].t);
    }
  });
});

describe('Simulation with a driver', () => {
  const agent = (id: string, stations: StationId[]): FloorAgent => ({
    id,
    name: id,
    role: 'Test agent',
    task: 'Test',
    stats: {},
    steps: stations.map((station, k) => ({ station, text: `step ${k + 1}`, tool: 'Read', duration: 1 })),
  });

  it('starts empty, and agents come, work the steps they are given, wait and leave', () => {
    const done: string[] = [];
    const driver: Driver = {
      done(sim, a) {
        done.push(`${a.id}:${a.idx}`);
        if (a.idx + 1 < a.steps.length) sim.go(a, a.idx + 1);
        else sim.remove(a.id);
      },
    };
    const sim = new Simulation(mockData, driver);
    expect(sim.agents).toEqual([]);
    const a = sim.add(agent('x', ['archive', 'terminal']), 'dispatch');
    expect(a.phase).toBe('wait');
    expect(a.seat.st).toBe('dispatch');
    sim.go(a, 0);
    expect(a.phase).toBe('walk');
    sim.step(60);
    expect(done).toEqual(['x:0', 'x:1']);
    expect(sim.agents).toEqual([]);
    expect(a.log.map((l) => l.text)).toEqual(['step 2', 'Walking to Terminal desks', 'step 1', 'Walking to File archive']);
  });

  it('leaves an agent waiting until its driver moves it on', () => {
    const sim = new Simulation(mockData, { done() {} });
    const a = sim.add(agent('y', ['dispatch']), 'dispatch');
    sim.go(a, 0);
    expect(a.phase).toBe('work');
    sim.step(10);
    expect(a.phase).toBe('wait');
    expect(sim.agents).toHaveLength(1);
  });

  it('calls tick before agents move, so a driver can bring agents on over time', () => {
    let brought = false;
    const sim = new Simulation(mockData, {
      tick(s) {
        if (!brought && s.t > 2) {
          brought = true;
          s.go(s.add(agent('z', ['web']), 'dispatch'), 0);
        }
      },
      done() {},
    });
    sim.step(1);
    expect(sim.agents).toHaveLength(0);
    sim.step(2);
    expect(sim.agents.map((a) => a.id)).toEqual(['z']);
  });

  it('frees a seat when its agent leaves', () => {
    const sim = new Simulation(mockData, { done() {} });
    const seats = STATIONS.archive.seats.length;
    for (let k = 0; k < seats; k++) sim.add(agent(`a${k}`, ['archive']), 'archive');
    expect(sim.add(agent('extra', ['archive']), 'archive').seat.i).toBe(-1);
    sim.remove('a0');
    expect(sim.add(agent('next', ['archive']), 'archive').seat.i).toBe(0);
  });
});
