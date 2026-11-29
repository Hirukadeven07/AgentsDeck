# AI evals tab — design

## Context

AgentsDeck shows who a project's agents are (Agent floor, Skills layer, Agent roster) but not what they did or where they fail. The user wants a fourth tab, **AI evals**, where someone can see what is failing in their agent workflow, built on the method in Husain & Shankar, *AI Evals: Everything You Need to Know* (2026-09-18). The paper's core: everything rests on **traces**; **error analysis** (a person reviews ~100 traces, writes notes on the first failure, groups notes into a **failure taxonomy**) comes before any automated eval; automated checks are **binary pass/fail, one failure each**, cheap code checks first; report a **pass-all rate** you can drill into per check, plus a **transition failure matrix** (last good step → first failure); avoid generic scores ("helpfulness") and number-heavy dashboards; separate *process* checks (steps, errors, retries) from *outcome* (did it meet the user's goal).

AgentsDeck is a static Vite/React site on Vercel with no server (ADR 0001); live activity was deferred to "a later decision". This is that decision, scoped to stay plug-and-play.

**Decisions made with the user**
- Easiest, plug-and-play first: evaluate the user's **coding-agent sessions**, starting with Claude Code, whose full traces already exist at `~/.claude/projects/<project>/*.jsonl` (verified on this machine: `user`/`assistant` lines with `tool_use` / `tool_result` blocks incl. `is_error`, `timestamp`, `sessionId`, `cwd`, `gitBranch`, `isSidechain`, `parentUuid`, plus many internal line types to ignore).
- Approach **A**: the user picks that folder in the browser; logs are read locally, never uploaded. No install, no server, no accounts.
- v1 scope: **automatic checks + review queue** (human pass/fail, notes, failure types). No AI judge in v1.
- Sessions are **remembered across reloads, trimmed**: traces kept in this browser's IndexedDB with long tool outputs cut, plus a **Forget sessions** button. Privacy line: "read and stored only in this browser, never uploaded".

**Calls I made (check these while reading)**
- Sub-agent logs live in separate files `<project>/<sessionId>/subagents/agent-*.jsonl` (+ `.meta.json`) carrying the parent `sessionId` (verified on this machine; no `isSidechain: true` lines in main files). They are **merged into the parent trace** as steps with `agent` = sub-agent id; one session = one trace.
- Overview shows **two figures, not one**: *process* pass-all rate (all automatic checks pass) and *outcome* fail rate from human reviews ("12 of 40 reviewed sessions failed"). A human Fail never changes the process number; trace lists show both badges.
- Evals state lives in **`Root`**, not `App`, so it survives switching the connected project. The tab has its own **Connect sessions** picker (different folder from the bar's Connect). A project filter (by `cwd`) defaults to the connected project's name when one is open, else "All projects". Header text on the evals tab is evals-specific; the bar stays as is.

## Approaches considered

| | How | Trade-off | Verdict |
|---|---|---|---|
| **A. Pick folder in browser** | Folder picker reads session `.jsonl` locally | Zero install, fits ADR 0001; not live (re-pick to refresh); macOS hides `.claude` (Cmd+Shift+.) | **Chosen** |
| B. Local helper `npx agentsdeck` | Small CLI watches logs, streams to the site | Live, also unlocks real agent floor; new npm package, one command | Later; plugs into the same trace model |
| C. Hosted backend | OTel ingest + DB + accounts for shipped AI products | Most work, running cost, privacy duties, breaks "no server, never tokens" | Later, on demand |

## Goals / non-goals / anti-goals

- **Goals:** pick folder → within seconds see which sessions fail which checks, where workflows break, and a review queue to mark sessions pass/fail with notes grouped into failure types.
- **Non-goals (v1):** live streaming, AI judge / LLM-as-judge, Codex/Cursor logs, shipped-product ingestion, CI evals, alerts, team sharing.
- **Anti-goals:** generic quality scores (helpfulness, coherence); a dashboard wall of numbers; uploading or storing session contents anywhere but the user's browser; storing API keys.

## Design

### Words (add to `GLOSSARY.md`)
**Trace** (one session, start to end; avoid run/span), **Step** (one message, tool call or tool result in a trace), **Trace source** (where traces come from: picked folder now, local helper later), **Check** (code rule returning pass/fail for one trace, with the step that failed), **Pass-all rate**, **Review** (a person's pass/fail + note on one trace), **Failure type** (a named group of failed reviews; the taxonomy), **Hotspot table** (transition failure matrix).

### New ADR `docs/adr/0002-ai-evals-from-local-session-logs.md`
Records: traces come from local session logs read in the browser and kept trimmed in IndexedDB on that browser only (amends ADR 0001's "parsed result in localStorage" to allow IndexedDB for traces); the `Trace` model is the seam that a later local helper (B) or hosted ingest (C) must produce; no AI judge until key handling is decided; reviews live in `localStorage` and can be exported.

### Code layout — new `src/evals/`
- `types.ts` — `Trace { id, project (cwd), title, branch, model, startedAt, endedAt, steps: Step[] }`; `Step { i, at, kind: 'user'|'assistant'|'tool_call'|'tool_result', agent ('main' or sub-agent id from `isSidechain`), tool?, summary, text?, isError, durationMs? }`.
- `sources/claudeCode.ts` — parses one `.jsonl` text into a `Trace`. Tolerant: reads only `user`/`assistant` lines and their content blocks, ignores unknown line types and bad lines; pairs `tool_use` with `tool_result` by `tool_use_id`. Title from `ai-title` line, else first user prompt.
- `sources/pick.ts` — from picked `File`s: keep `*.jsonl` session files (works whether the user picks `.claude`, `.claude/projects`, or one project folder); group `*/subagents/agent-*.jsonl` under their parent session and merge them into its trace; newest first by `lastModified`; cap (builder's call, e.g. 500 sessions, skip files > 50 MB) and report what was skipped. Extend `PickedFile` in `src/connect/sources/local.ts` with optional `lastModified` or add a sibling type — do not use `makeTree`'s 256 KB cap here.
- `parse.worker.ts` — parsing runs in a Web Worker with progress messages so the page stays smooth (Vite supports `new Worker(new URL(...), { type: 'module' })`).
- `checks.ts` — pure functions, each `(t: Trace) => { pass: boolean; step?: number; why: string }`:
  1. **Tool error** — a tool result with `is_error` (excluding user rejections).
  2. **Rejected or interrupted** — user rejected a tool call or interrupted the turn (`[Request interrupted by user]`, rejection tool results).
  3. **Retry loop** — same tool called 3+ times in a row after an error, or with the same input.
  4. **Ended mid-task** — trace ends on a tool call/result or user message with no final assistant reply.
  5. **Sub-agent failed** — a sidechain step errored.
  These are **process checks**; the UI labels them so, and treats reviews as the outcome truth (paper p.59). Long/expensive traces are a *sampling signal*, not a check.
- `store.ts` — IndexedDB (`agentsdeck-evals` db, versioned) holding trimmed traces: tool outputs and long texts cut to a few KB each (exact limit builder's call), full user prompts and assistant replies kept up to a cap. Loaded on tab open; **Forget sessions** clears it (reviews kept unless the user also clears them). Re-picking merges by trace id, newest wins.
- `report.ts` — process pass-all rate, outcome fail rate from reviews, per-check failure rate, first-failure step per trace, hotspot table (rows: tool of last good step, cols: tool of first failure; top ~8 tools, rest "other").
- `sample.ts` — review queue of up to 100: traces failing a check, outliers (most steps), and always some random ones (paper: keep random in every batch). Stable order, stored.
- `reviews.ts` — `localStorage` key `agentsdeck:evals`, versioned `v: 1`, like `src/connect/remember.ts`: `{ reviews: { [traceId]: { verdict: 'pass'|'fail'|'defer', note, types: string[], at } }, types: [{ id, name, description }] }`. Export/import JSON. Saturation hint: "your last N fail reviews added no new failure type".
- `src/data/mock/traces.ts` — ~20 made-up demo traces with realistic failures so the tab is not empty on the public demo.

### UI
- `App.tsx`: add `['evals', 'AI evals']` as the 4th toggle option and key `4`. Introduce `ViewId = LayerId | 'evals'` so `LayerId`/`RENDERERS` stay canvas-only; when `view === 'evals'`, render `<EvalsView>` in place of `Stage` + `SidePanel`. Hash `#evals`; title "AI evals · AgentsDeck". `LayerToggle` already takes any list.
- `src/components/evals/EvalsView.tsx` — header "N traces from M projects", **Connect sessions** button (folder picker with a short how-to: path per OS, macOS hidden-folder shortcut, "read here, never uploaded"), project filter.
  - **Overview:** two headline figures (process pass-all, outcome fail rate from reviews) → per-check rows (rate + bar, click to list failing traces) → failure types from reviews with counts → hotspot table → "Review queue: 23 of 100 reviewed [Start reviewing]". Demo traces + "this is demo data" badge until sessions are connected.
  - **Trace view** (`TraceView.tsx`): user prompts and assistant replies in full; tool calls one line each, output collapsed; errored steps marked; first failure highlighted; failed checks listed at the side.
  - **Review** (`ReviewPanel.tsx` beside the trace view): Pass / Fail / Defer, note ("what went wrong first?"), failure-type tags with autocomplete + create; hotkeys `N`/`P` next/prev, `1` pass, `2` fail, `D` defer, `?` help; progress bar.
- Styling follows `src/styles.css` (`.seg`, panel styles), mobile stacks vertically; on phones show demo + note that sessions are read on a computer.

### Left to the builder
Exact caps and sample mix; exact rejection/interrupt markers (confirm against real logs and current Claude Code docs, copy anonymised lines into fixtures); component split; whether to keep a File System Access handle for one-click refresh on Chromium (nice-to-have).

## Delivery (PR-only workflow, PR bodies via the `pr` skill, Claude co-author trailer)

1. **Spec + model + reader** — commit this design as `docs/superpowers/specs/2026-11-29-ai-evals-design.md`, ADR 0002, glossary terms; `src/evals/types.ts`, `sources/claudeCode.ts`, `sources/pick.ts`, worker; tests with anonymised fixture lines.
2. **Checks + report + sampling** — `checks.ts`, `report.ts`, `sample.ts`, `reviews.ts`, mock traces; table-driven tests per check (pass and fail cases each).
3. **AI evals tab** — toggle option, `ViewId`, `EvalsView` overview with demo data, Connect sessions flow.
4. **Trace view + review queue** — `TraceView`, `ReviewPanel`, failure types, hotkeys, export/import.
5. **Docs** — README section, `docs/development.md` note on the trace seam.

## Verification
- `npm run build` (typecheck) and `npm test` pass at each PR; new tests: parser on fixture lines (incl. unknown line types, broken JSON, sidechains), each check pass/fail, report maths (pass-all, hotspot counts), sampler keeps random share, reviews storage round-trip/versioning; extend `App.test.tsx` for the 4th option.
- Manual: `npm run dev`, open `#evals`, confirm demo data; Connect sessions → pick `C:\Users\hiruk\.claude\projects` → traces load with progress, checks and hotspot table make sense against a known session; sub-agent work appears inside its parent trace; review 5 traces with hotkeys, reload, traces and reviews both come back without re-picking; Forget sessions empties the tab back to demo data; export JSON. Add `fake-indexeddb` (dev) or an in-memory store interface for `store.ts` tests. Check phone layout with the browser pane's mobile preset.
