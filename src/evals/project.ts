import type { Trace } from './types';

/** Names as people read them: a session's project folder, and a tool without its MCP prefix. */

/** The last folder of a path, on Windows or anywhere else. */
export function projectName(path: string): string {
  return path.split(/[/\\]/).filter(Boolean).at(-1) ?? '';
}

/** Each project folder name among the traces once, sorted. */
export function projectsOf(traces: Trace[]): string[] {
  return [...new Set(traces.map((t) => projectName(t.project)))].sort((a, b) => a.localeCompare(b));
}

/** Whether a session's folder is the connected project (`owner/repo` or a folder name): last parts compared, ignoring case. */
export function projectMatches(cwd: string, project: string): boolean {
  const a = projectName(cwd).toLowerCase();
  const b = (project.split('/').filter(Boolean).at(-1) ?? '').toLowerCase();
  return a !== '' && a === b;
}

/** `mcp__server__tool` reads as `server · tool`; any other name stays as it is. */
export function toolLabel(name: string): string {
  const m = /^mcp__(.+?)__(.+)$/.exec(name);
  return m ? `${m[1]} · ${m[2]}` : name;
}
