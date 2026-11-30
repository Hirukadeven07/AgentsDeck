/**
 * What an eval looks at: one agent session turned into a flat list of steps.
 * Every log format (Claude Code today) is parsed into this one shape, so the checks never
 * need to know where a session came from.
 */

export type StepKind = 'user' | 'assistant' | 'tool_call' | 'tool_result';

export interface Step {
  /** Position in `trace.steps` after the main log and the sub-agent logs are merged and sorted. */
  i: number;
  /** When it happened, in ms since the epoch. */
  at: number;
  kind: StepKind;
  /** 'main', or the id of the sub-agent that did it. */
  agent: string;
  /** The tool's name, on a tool_call and its tool_result. */
  tool?: string;
  /** The tool_use id a call and its result share. */
  callId?: string;
  /** Trimmed. A tool_call's text is its input as JSON. */
  text: string;
  /** True when a tool_result reported an error. */
  isError: boolean;
}

export interface SubAgent {
  id: string;
  type?: string;
  /** Its task, from the call that started it. */
  description?: string;
  /** The agent that started it: 'main' or another sub-agent's id. Missing on traces stored before it was read, which means 'main'. */
  parent?: string;
  /** The tool_use id of the `Task`/`Agent` call that started it, when known. */
  callId?: string;
}

export interface Trace {
  /** The session id. */
  id: string;
  /** The folder the session ran in. */
  project: string;
  title: string;
  branch?: string;
  model?: string;
  startedAt: number;
  endedAt: number;
  steps: Step[];
  agents: SubAgent[];
}

/** Longest text kept per step, in characters: logs hold whole files and long replies that checks never need. */
export const TRIM = { tool: 2000, message: 20000 } as const;
