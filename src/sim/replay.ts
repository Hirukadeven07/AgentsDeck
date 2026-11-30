import type { AgentStep, FloorAgent, Skill, StationId } from '../data/types';
import { agentIds, agentLabel, MAIN } from '../evals/agents';
import { HANDBACK_TOOLS, runChecks } from '../evals/checks';
import { toolLabel } from '../evals/project';
import type { Step, Trace } from '../evals/types';
import type { Driver, LiveAgent, Simulation } from './simulation';

/**
 * A replay: one session acted out on the agent floor. The main agent starts at dispatch; each tool call
 * sends it to the station that call needs. A Task/Agent call brings its sub-agent onto the floor at dispatch,
 * where it walks its own steps and comes back to hand its result over before it leaves.
 * Every step plays for a fixed beat, whatever its real time was. A step may start only once every step
 * that really happened before it has started, so real order and real parallel work are kept, real gaps are not.
 */

/** Simulated seconds each tool call plays for. */
export const BEAT = 3;
const HANDBACK_BEAT = 1.5;
const SPAWN_TOOLS = new Set(['Task', 'Agent']);
const TEXT_MAX = 80;

const READS = new Set(['Read', 'Grep', 'Glob', 'LS', 'NotebookRead']);
const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const SHELL = new Set(['Bash', 'PowerShell', 'BashOutput', 'KillShell']);
const WEB = new Set(['WebFetch', 'WebSearch']);
const PLANNING = new Set(['TodoWrite', 'EnterPlanMode', 'ExitPlanMode', 'TaskCreate', 'TaskUpdate']);

/** The station a tool call needs. A skill goes to the room of its rack's kind. */
export function stationOf(tool: string, skill?: Skill): StationId {
  if (tool === 'Skill') return skill?.kind === 'sf' ? 'stateful' : 'stateless';
  if (READS.has(tool)) return 'archive';
  if (EDITS.has(tool)) return 'editor';
  if (WEB.has(tool) || tool.startsWith('mcp__')) return 'web';
  if (PLANNING.has(tool)) return 'planning';
  if (SPAWN_TOOLS.has(tool) || HANDBACK_TOOLS.has(tool)) return 'dispatch';
  if (SHELL.has(tool)) return 'terminal';
  return 'terminal';
}

const short = (text: string) => {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > TEXT_MAX ? `${one.slice(0, TEXT_MAX - 1)}…` : one;
};

function input(step: Step): Record<string, unknown> {
  try {
    const v = JSON.parse(step.text);
    return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
  } catch {
    // a long input was trimmed in the log and no longer parses
    return {};
  }
}

/** What the call did, in a line: `Read checkout.ts`, `Bash npm test`, `Agent Find the auth code`. */
function describe(step: Step): string {
  const tool = step.tool ?? 'tool';
  const i = input(step);
  const pick = (...keys: string[]) => keys.map((k) => i[k]).find((v): v is string => typeof v === 'string' && v.trim() !== '');
  const file = pick('file_path', 'notebook_path', 'path');
  const detail = SPAWN_TOOLS.has(tool)
    ? pick('description', 'subagent_type')
    : HANDBACK_TOOLS.has(tool)
      ? 'its result'
      : (pick('command', 'pattern', 'url', 'query', 'skill') ?? (file ? file.split(/[/\\]/).pop() : undefined));
  return short(`${HANDBACK_TOOLS.has(tool) ? 'Handed back' : toolLabel(tool)}${detail ? ` ${detail}` : ''}`);
}

type Event = { i: number; agent: string } & ({ kind: 'step'; idx: number } | { kind: 'note'; text: string });

export interface ReplayPlan {
  agents: FloorAgent[];
  /** Each sub-agent's floor id → the trace step whose call starts it, when known. */
  spawnAt: Map<string, number>;
  events: Event[];
  /** The index of each sub-agent's last step, the hand-back at dispatch. */
  handback: Map<string, number>;
}

export const replayId = (agent: string) => `replay:${agent}`;

/** Turns a session into the agents that act it out and the order their steps start in. */
export function planReplay(trace: Trace, skills: Record<string, Skill>): ReplayPlan {
  const results = runChecks(trace);
  const failing = new Set(Object.values(results).flatMap((r) => (!r.pass && r.step !== undefined ? [r.step] : [])));
  // a failure found on a result marks the call it answers
  const callOfResult = new Map<number, number>();
  const callAt = new Map<string, number>();
  for (const s of trace.steps) {
    if (s.kind === 'tool_call' && s.callId) callAt.set(s.callId, s.i);
    if (s.kind === 'tool_result' && s.callId && callAt.has(s.callId)) callOfResult.set(s.i, callAt.get(s.callId)!);
  }
  const bad = new Set([...failing].map((i) => callOfResult.get(i) ?? i));

  const ids = agentIds(trace).filter((id) => trace.steps.some((s) => s.agent === id));
  const steps = new Map<string, AgentStep[]>(ids.map((id) => [id, []]));
  const events: Event[] = [];
  for (const s of trace.steps) {
    const list = steps.get(s.agent);
    if (!list) continue;
    const agent = replayId(s.agent);
    if (s.kind === 'tool_call') {
      const tool = s.tool ?? 'tool';
      const skillName = tool === 'Skill' ? input(s).skill : undefined;
      const skill = typeof skillName === 'string' ? skills[skillName] : undefined;
      list.push({ station: stationOf(tool, skill), text: describe(s), tool: skill ? skill.id : tool, duration: BEAT, ...(bad.has(s.i) ? { bad: true } : {}) });
      events.push({ i: s.i, agent, kind: 'step', idx: list.length - 1 });
    } else if (s.kind === 'assistant' && s.text) {
      events.push({ i: s.i, agent, kind: 'note', text: short(`Reply: ${s.text}`) });
    } else if (s.kind === 'user' && s.agent === MAIN && s.text) {
      events.push({ i: s.i, agent, kind: 'note', text: short(`You: ${s.text}`) });
    } else if (bad.has(s.i)) {
      // a failing step with no call of its own, such as an interruption
      events.push({ i: s.i, agent, kind: 'note', text: short(s.text || 'Stopped here') });
    }
  }

  const handback = new Map<string, number>();
  const agents: FloorAgent[] = ids.map((id) => {
    const list = steps.get(id)!;
    const main = id === MAIN;
    if (!main) {
      list.push({ station: 'dispatch', text: 'Handed its result back', tool: 'handback', duration: HANDBACK_BEAT });
      handback.set(replayId(id), list.length - 1);
    }
    const sub = trace.agents.find((a) => a.id === id);
    return {
      id: replayId(id),
      name: main ? 'Main agent' : (sub?.type ?? 'Sub-agent'),
      role: main ? 'Started the session' : 'Sub-agent',
      task: main ? trace.title : (sub?.description ?? agentLabel(trace, id)),
      steps: list.length ? list : [{ station: 'dispatch', text: 'Talking with you', tool: 'reply', duration: BEAT }],
      stats: trace.model ? { model: trace.model } : {},
    };
  });

  const spawnAt = new Map<string, number>();
  for (const a of trace.agents) {
    const at = a.callId ? callAt.get(a.callId) : undefined;
    if (at !== undefined) spawnAt.set(replayId(a.id), at);
  }
  return { agents, spawnAt, events, handback };
}

/** Plays a plan on a simulation that starts empty. `finished` turns true once the whole session has played. */
export class Replay implements Driver {
  finished = false;
  private cursor = 0;
  private plan: ReplayPlan;
  private arrived = new Set<string>();
  private handing = new Set<string>();
  private left: Map<string, number>;
  private byId: Map<string, FloorAgent>;

  constructor(plan: ReplayPlan) {
    this.plan = plan;
    this.byId = new Map(plan.agents.map((a) => [a.id, a]));
    this.left = new Map(plan.agents.map((a) => [a.id, 0]));
    for (const e of plan.events) this.left.set(e.agent, (this.left.get(e.agent) ?? 0) + 1);
  }

  private bring(sim: Simulation, id: string): LiveAgent | undefined {
    if (!this.arrived.has(id)) {
      const d = this.byId.get(id);
      if (!d) return undefined;
      this.arrived.add(id);
      return sim.add(d, 'dispatch');
    }
    return sim.agents.find((a) => a.id === id);
  }

  tick(sim: Simulation) {
    const main = replayId(MAIN);
    if (!this.arrived.has(main) && this.byId.has(main)) this.bring(sim, main);
    const { events } = this.plan;
    while (this.cursor < events.length) {
      const e = events[this.cursor];
      // a sub-agent comes on as the call that starts it plays, or else at its first step
      const a = this.bring(sim, e.agent);
      // a step or a reply comes after the agent's step before it is done
      if (a && a.phase !== 'wait') break;
      if (a && e.kind === 'step') {
        sim.go(a, e.idx);
        for (const [id, at] of this.plan.spawnAt) if (at === e.i) this.bring(sim, id);
      } else if (a && e.kind === 'note') {
        sim.note(a, e.text);
      }
      this.cursor++;
      this.left.set(e.agent, this.left.get(e.agent)! - 1);
      if (a) this.handBackIfDone(sim, a);
    }
    if (this.cursor >= events.length) this.finished = sim.agents.every((a) => a.phase === 'wait' && !this.plan.handback.has(a.id));
  }

  done(sim: Simulation, a: LiveAgent) {
    if (this.handing.has(a.id)) return sim.remove(a.id);
    this.handBackIfDone(sim, a);
  }

  /** A sub-agent with nothing left to do walks back to dispatch and hands its result over. */
  private handBackIfDone(sim: Simulation, a: LiveAgent) {
    const last = this.plan.handback.get(a.id);
    if (last === undefined || a.phase !== 'wait' || this.left.get(a.id)! > 0 || this.handing.has(a.id)) return;
    this.handing.add(a.id);
    sim.go(a, last);
  }
}
