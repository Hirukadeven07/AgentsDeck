/**
 * The agent floor's activity: agents arrive, walk to stations, work their steps, and leave.
 * The simulation owns seats, walking and logs; a `Driver` decides what each agent does next.
 * The demo's looping scripts are one driver (`scripted`), a replayed session is another, and a
 * live event stream can be a third without the floor changing.
 */
import type { AgentsDeckData, FloorAgent, StationId } from '../data/types';
import { AISLE, STATIONS, WALK_SPEED } from '../world/floor';

/** Decides what agents do. Called by the simulation; acts on it through `add`, `go` and `remove`. */
export interface Driver {
  /** Once per sub-step, before agents move: bring agents on, move waiting ones on, take finished ones off. */
  tick?(sim: Simulation): void;
  /** An agent finished its step and now waits. Give it another with `go`, or leave it waiting. */
  done(sim: Simulation, a: LiveAgent): void;
}

export type LogKind = 'sl' | 'sf' | 'tool' | 'walk' | 'done';

export interface LogEntry {
  t: number;
  text: string;
  k: LogKind;
  tool?: string;
  st: StationId;
  /** The step this line starts failed a process check (replays only). */
  bad?: boolean;
}

export interface Seat {
  st: StationId;
  /** Seat index, or -1 when the agent is standing beside a full room. */
  i: number;
  x: number;
  y: number;
}

export interface LiveAgent extends FloorAgent {
  idx: number;
  x: number;
  y: number;
  /** `wait`: finished its step, standing at its seat until its driver moves it on. */
  phase: 'work' | 'walk' | 'wait';
  left: number;
  path: { x: number; y: number }[];
  seat: Seat;
  log: LogEntry[];
  fx: number;
  fy: number;
  seed: number;
  tool: string;
}

/** Wall-clock time shown at simulation time 0. */
const BASE = 9 * 3600 + 12 * 60;
export const fmtTime = (t: number) => {
  const s = Math.floor(BASE + t);
  return [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60].map((v) => String(v).padStart(2, '0')).join(':');
};

export class Simulation {
  t = 0;
  agents: LiveAgent[] = [];
  /** Calls per skill today, counting up as agents use them. */
  calls: Record<string, number>;
  private occ: Record<StationId, (string | null)[]>;
  private counting = false;
  private data: AgentsDeckData;
  private driver: Driver;
  private added = 0;

  /** With no driver, the floor agents loop through their scripts, warmed up so the floor is mid-activity. */
  constructor(data: AgentsDeckData, driver?: Driver) {
    this.data = data;
    this.calls = Object.fromEntries(Object.values(data.skills).map((s) => [s.id, s.callsToday ?? 0]));
    this.occ = Object.fromEntries(Object.values(STATIONS).map((s) => [s.id, s.seats.map(() => null)])) as Record<StationId, (string | null)[]>;
    this.driver = driver ?? scripted;
    if (driver) {
      this.counting = true;
      return;
    }
    data.floorAgents.forEach((d, i) => {
      const idx = (i * 2 + 1) % d.steps.length;
      const a = this.add(d, d.steps[idx].station);
      this.go(a, idx);
      a.left *= Math.random();
    });
    // Warm up so the floor is mid-activity when the page opens.
    for (let i = 0; i < 900; i++) this.advance(0.1);
    this.counting = true;
  }

  kindOf(tool: string): 'sl' | 'sf' | 'tool' {
    return this.data.skills[tool]?.kind ?? 'tool';
  }

  /** Advance by dt simulated seconds, in small sub-steps. */
  step(dt: number) {
    let d = dt;
    while (d > 0) {
      const s = Math.min(d, 0.05);
      this.advance(s);
      d -= s;
    }
  }

  /** Brings an agent onto the floor, waiting at a seat in `station`, before its first step. */
  add(d: FloorAgent, station: StationId): LiveAgent {
    const a: LiveAgent = { ...d, idx: 0, x: 0, y: 0, phase: 'wait', left: 0, path: [], seat: { st: station, i: -1, x: 0, y: 0 }, log: [], fx: 0, fy: -1, seed: this.added++ * 1.7, tool: '' };
    a.seat = this.takeSeat(station, a);
    a.x = a.seat.x;
    a.y = a.seat.y;
    this.agents.push(a);
    return a;
  }

  /** Sends an agent to its step `idx`: it walks to that step's station if it is not there, then works. */
  go(a: LiveAgent, idx: number) {
    a.idx = idx;
    const sid = a.steps[idx].station;
    const old = a.seat;
    this.release(a);
    const seat = this.takeSeat(sid, a);
    a.path = this.planPath(a, seat);
    a.seat = seat;
    if (old.st === sid && Math.hypot(seat.x - a.x, seat.y - a.y) < 0.05) {
      a.path = [];
      this.startWork(a);
      return;
    }
    a.phase = 'walk';
    this.addLog(a, 'Walking to ' + STATIONS[sid].name, 'walk');
  }

  /** Takes an agent off the floor. */
  remove(id: string) {
    const a = this.agents.find((x) => x.id === id);
    if (!a) return;
    this.release(a);
    this.agents = this.agents.filter((x) => x !== a);
  }

  /** Adds a line to an agent's log without starting a step, such as a reply or a hand-back. */
  note(a: LiveAgent, text: string, k: LogKind = 'done') {
    this.addLog(a, text, k);
  }

  private advance(dt: number) {
    this.t += dt;
    this.driver.tick?.(this);
    for (const a of this.agents) this.update(a, dt);
  }

  private takeSeat(sid: StationId, a: LiveAgent): Seat {
    const s = STATIONS[sid];
    const occ = this.occ[sid];
    for (let i = 0; i < s.seats.length; i++)
      if (!occ[i]) {
        occ[i] = a.id;
        return { st: sid, i, x: s.seats[i][0], y: s.seats[i][1] };
      }
    const j = Math.floor(Math.random() * s.seats.length);
    return { st: sid, i: -1, x: s.seats[j][0] + 0.55, y: s.seats[j][1] + (s.top ? 0.25 : -0.25) };
  }

  private release(a: LiveAgent) {
    if (a.seat.i >= 0 && this.occ[a.seat.st][a.seat.i] === a.id) this.occ[a.seat.st][a.seat.i] = null;
  }

  private addLog(a: LiveAgent, text: string, k: LogKind, tool?: string, bad?: boolean) {
    a.log.unshift({ t: this.t, text, k, tool, st: a.steps[a.idx]?.station ?? a.seat.st, ...(bad ? { bad } : {}) });
    if (a.log.length > 40) a.log.pop();
  }

  private planPath(a: LiveAgent, to: Seat) {
    if (a.seat.st === to.st) return [{ x: to.x, y: to.y }];
    const p: { x: number; y: number }[] = [];
    if (Math.abs(a.y - AISLE) > 0.01) p.push({ x: a.x, y: AISLE });
    p.push({ x: to.x, y: AISLE });
    p.push({ x: to.x, y: to.y });
    return p;
  }

  private startWork(a: LiveAgent) {
    const { station, text, tool, duration, bad } = a.steps[a.idx];
    a.phase = 'work';
    a.left = duration * (0.8 + Math.random() * 0.45);
    a.tool = tool;
    a.fx = 0;
    a.fy = STATIONS[station].top ? -1 : 1;
    if (this.counting && this.calls[tool] !== undefined) this.calls[tool]++;
    this.addLog(a, text, this.kindOf(tool), tool, bad);
  }

  private update(a: LiveAgent, dt: number) {
    if (a.phase === 'walk') {
      let m = WALK_SPEED * dt;
      while (m > 0 && a.path.length) {
        const p = a.path[0];
        const dx = p.x - a.x;
        const dy = p.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d > 1e-6) {
          a.fx = dx / d;
          a.fy = dy / d;
        }
        if (d <= m) {
          a.x = p.x;
          a.y = p.y;
          m -= d;
          a.path.shift();
        } else {
          a.x += (dx / d) * m;
          a.y += (dy / d) * m;
          m = 0;
        }
      }
      if (!a.path.length) this.startWork(a);
    } else if (a.phase === 'work') {
      a.left -= dt;
      if (a.left <= 0) {
        a.phase = 'wait';
        this.driver.done(this, a);
      }
    }
  }
}

/** The demo: each agent loops through its script for ever. */
export const scripted: Driver = {
  done(sim, a) {
    const next = (a.idx + 1) % a.steps.length;
    a.idx = next;
    if (next === 0) sim.note(a, 'Task complete. Back to Dispatch for the next ticket.');
    sim.go(a, next);
  },
};
