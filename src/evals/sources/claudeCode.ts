import { TRIM, type Step, type SubAgent, type Trace } from '../types';

/**
 * Turns a Claude Code session log into a Trace.
 * - a log is one JSON object per line; only `user` and `assistant` lines carry the conversation,
 *   the many other line types (costs, modes, snapshots) are skipped so new ones never break it
 * - a line that does not parse, such as a half-written last line, is skipped too
 * - text Claude Code writes on the person's side (meta lines, slash-command echoes, reminders) is skipped,
 *   so it never names a session or counts as the person's last message
 * - sub-agents keep their own logs; their steps are merged in by time and tagged with the agent
 */

/** A sub-agent's log text and, when there is one, the text of its `.meta.json`. */
export interface RawLog {
  text: string;
  meta?: string;
}

type Json = Record<string, unknown>;

const CONTINUED = 'This session is being continued from a previous conversation';

/**
 * User-side text that Claude Code writes itself, not the person: slash-command echoes, local command
 * output, reminders and the caveat before them. Never a prompt, so never a title and never the last word.
 */
const WRAPPERS = ['<command-name>', '<command-message>', '<command-args>', '<local-command-stdout>', '<local-command-stderr>', '<system-reminder>', 'Caveat:'];
const isWrapper = (text: string) => WRAPPERS.some((w) => text.startsWith(w));

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function lines(text: string): Json[] {
  const out: Json[] = [];
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    const line = parseJson(raw);
    if (isObject(line)) out.push(line);
  }
  return out;
}

const trim = (text: string, max: number) => text.trim().slice(0, max);

/** A tool result's content is a string or a list of text blocks. */
function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => (isObject(b) && b.type === 'text' && typeof b.text === 'string' ? b.text : '')).filter(Boolean).join('\n');
}

/** The steps in one log. `tools` maps a tool_use id to its tool name, so a result can say which tool it came from. */
function stepsOf(log: Json[], agent: string, tools: Map<string, string>): Omit<Step, 'i'>[] {
  const steps: Omit<Step, 'i'>[] = [];
  for (const line of log) {
    if (line.type !== 'user' && line.type !== 'assistant') continue;
    // meta lines are Claude Code's own: the local-command caveat, an expanded skill
    if (line.isMeta === true) continue;
    const at = Date.parse(String(line.timestamp));
    const message = isObject(line.message) ? line.message : undefined;
    if (!message || Number.isNaN(at)) continue;
    const kind = line.type;
    const push = (s: Partial<Step> & Pick<Step, 'kind' | 'text'>) => steps.push({ at, agent, isError: false, ...s });
    const say = (raw: string) => {
      const text = trim(raw, TRIM.message);
      if (kind === 'user' && isWrapper(text)) return;
      push({ kind, text });
    };

    if (typeof message.content === 'string') {
      say(message.content);
      continue;
    }
    if (!Array.isArray(message.content)) continue;
    for (const block of message.content) {
      if (!isObject(block)) continue;
      if (block.type === 'text' && typeof block.text === 'string') {
        say(block.text);
      } else if (block.type === 'tool_use' && kind === 'assistant') {
        const callId = str(block.id);
        const tool = str(block.name);
        if (callId && tool) tools.set(callId, tool);
        push({ kind: 'tool_call', tool, callId, text: trim(JSON.stringify(block.input ?? {}), TRIM.tool) });
      } else if (block.type === 'tool_result') {
        const callId = str(block.tool_use_id);
        push({
          kind: 'tool_result',
          tool: callId ? tools.get(callId) : undefined,
          callId,
          text: trim(resultText(block.content), TRIM.tool),
          isError: block.is_error === true,
        });
      }
    }
  }
  return steps;
}

/** The first thing the person asked, which names a session that has no title line. */
function firstPrompt(steps: Omit<Step, 'i'>[]): string {
  return steps.find((s) => s.kind === 'user' && s.agent === 'main' && s.text && !s.text.startsWith(CONTINUED))?.text ?? '';
}

/**
 * The session as a Trace, or null when the log holds no prompt or reply to look at.
 * `fallbackId` (the log file's name) is the id when no line names the session.
 */
export function parseClaudeSession(main: string, subagents: RawLog[] = [], fallbackId = ''): Trace | null {
  const log = lines(main);
  const mainSteps = stepsOf(log, 'main', new Map());
  if (!mainSteps.some((s) => s.kind === 'user' || s.kind === 'assistant')) return null;

  const all = [...mainSteps];
  const agents: SubAgent[] = [];
  subagents.forEach((raw, n) => {
    const subLog = lines(raw.text);
    const id = str(subLog.find((l) => str(l.agentId))?.agentId) ?? `agent-${n + 1}`;
    // a loop, not push(...steps): spreading a sub-agent's 100k+ steps as arguments overflows the stack
    for (const step of stepsOf(subLog, id, new Map())) all.push(step);
    const meta = raw.meta ? parseJson(raw.meta) : undefined;
    const agent: SubAgent = { id };
    if (isObject(meta)) {
      const type = str(meta.agentType);
      const description = str(meta.description);
      if (type) agent.type = type;
      if (description) agent.description = description;
    }
    agents.push(agent);
  });

  // Array.prototype.sort is stable, so steps with the same time keep their log order.
  const steps: Step[] = all.sort((a, b) => a.at - b.at).map((s, i) => ({ ...s, i }));

  const first = (key: string) => str(log.find((l) => str(l[key]))?.[key]);
  const model = str(log.map((l) => (isObject(l.message) ? l.message.model : undefined)).find((m) => str(m)));
  return {
    id: first('sessionId') ?? fallbackId,
    project: first('cwd') ?? '',
    title: first('aiTitle') ?? firstPrompt(steps),
    branch: first('gitBranch'),
    model,
    startedAt: steps[0].at,
    endedAt: steps[steps.length - 1].at,
    steps,
    agents,
  };
}
