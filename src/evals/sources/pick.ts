/**
 * Finds Claude Code session logs among the files of a picked folder. Nothing is read here:
 * files are matched by path and size only, so picking all of `.claude` stays quick and the
 * settings, memory and plugin files in it are never opened.
 */

/** The parts of a browser `File` this needs. `webkitRelativePath` starts with the picked folder's own name. */
export interface PickedLog {
  webkitRelativePath: string;
  size: number;
  lastModified: number;
  text(): Promise<string>;
}

export interface SessionGroup {
  id: string;
  main: PickedLog;
  subagents: { log: PickedLog; meta?: PickedLog }[];
}

export interface Skipped {
  /** Files over MAX_BYTES, which are never read. */
  tooBig: number;
  /** Sessions left out because only the newest MAX_SESSIONS are kept. */
  overCap: number;
  /** Sessions whose files failed to read or parse, such as one still being written. Counted while loading. */
  unreadable: number;
}

export const MAX_SESSIONS = 500;
export const MAX_BYTES = 50 * 2 ** 20;

const SESSION_ID = /^[0-9a-f-]{36}$/i;

export function groupSessions(files: Iterable<PickedLog>): { groups: SessionGroup[]; skipped: Skipped } {
  const skipped: Skipped = { tooBig: 0, overCap: 0, unreadable: 0 };
  const mains = new Map<string, PickedLog>();
  const subs = new Map<string, Map<string, { log?: PickedLog; meta?: PickedLog }>>();

  for (const file of files) {
    const parts = file.webkitRelativePath.split('/');
    const name = parts[parts.length - 1];
    const parent = parts[parts.length - 2];

    if (name.endsWith('.jsonl') && parent !== 'subagents' && SESSION_ID.test(name.slice(0, -6))) {
      if (file.size > MAX_BYTES) skipped.tooBig++;
      else mains.set(name.slice(0, -6), file);
      continue;
    }

    const sessionId = parts[parts.length - 3];
    if (parent === 'subagents' && sessionId && SESSION_ID.test(sessionId) && name.startsWith('agent-')) {
      const isMeta = name.endsWith('.meta.json');
      if (!isMeta && !name.endsWith('.jsonl')) continue;
      if (file.size > MAX_BYTES) {
        skipped.tooBig++;
        continue;
      }
      const agentKey = name.slice(0, isMeta ? -10 : -6);
      const agents = subs.get(sessionId) ?? new Map();
      const entry = agents.get(agentKey) ?? {};
      entry[isMeta ? 'meta' : 'log'] = file;
      agents.set(agentKey, entry);
      subs.set(sessionId, agents);
    }
  }

  const all: SessionGroup[] = [...mains].map(([id, main]) => ({
    id,
    main,
    subagents: [...(subs.get(id) ?? [])].flatMap(([, e]) => (e.log ? [{ log: e.log, meta: e.meta }] : [])),
  }));
  all.sort((a, b) => b.main.lastModified - a.main.lastModified);
  skipped.overCap = Math.max(0, all.length - MAX_SESSIONS);
  return { groups: all.slice(0, MAX_SESSIONS), skipped };
}
