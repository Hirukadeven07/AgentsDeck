# 2. Build AI evals from local session logs

- **Status:** Accepted
- **Date:** 2026-11-29

## Context

AgentsDeck shows who a project's agents are, but not what they did or where they fail. An AI evals tab should show what is failing in an agent workflow. It rests on **traces**: one session from start to end.

Claude Code already writes every session to disk as a JSONL log under `~/.claude/projects/`. These logs hold the messages, tool calls and tool results of each session. The format is not documented, so it can change.

The app is a static site on Vercel with no server. ADR 0001 keeps files in the browser and stores only the parsed result in `localStorage`. Traces are larger than that and can hold private text.

## Decision

Traces come from local Claude Code session logs that the user picks in the browser.

1. A **trace source** reads the picked folder. A worker parses the logs, so the page stays responsive.
2. Each trace is trimmed and kept in IndexedDB, on that browser only. This amends ADR 0001's "`localStorage` only" for traces. Nothing is uploaded.
3. `Trace` in `src/evals/types.ts` is the seam. A later local helper or a hosted ingest must produce the same type, and the UI does not change.
4. **Checks** are code rules. There is no AI judge until we decide how to handle API keys.
5. **Reviews** live in `localStorage` and can be exported.

## Consequences

- The tab is not live. People pick a folder again to see new sessions.
- macOS hides `.claude` in the folder picker, so people need a way to reach it.
- The log format is undocumented and may change. The parser ignores what it does not know, and its fixtures copy real logs.
- A local helper, hosted ingest and an AI judge are later decisions. The `Trace` seam keeps them open.
