# Sub-agents everywhere: design

Date: 2026-11-30

## Why

A main agent hands work to **sub-agents** (Claude Code's `Task`/`Agent` calls), and much of a session's work happens inside them. Today AgentsDeck reads sub-agent logs but treats them as second-class. Two checks look only at the main agent, every sub-agent error lands in one catch-all check, and built-in sub-agents like `Explore` appear nowhere on the roster. Connected agents never walk the floor at all. The owner wants sub-agents tracked like the main agents in all three places: evals, the roster and the floor.

## Goals

- **Evals:** every process check runs on every agent in a session. A failure names the agent and its task. The overview shows pass rates by agent type, and the trace view can show one agent's steps.
- **Roster:** every sub-agent type that could run is on the roster, including Claude Code's built-in ones. When sessions are connected, each agent shows its runs and pass rate.
- **Floor:** any session can be replayed on the agent floor. The main agent and its sub-agents walk to the stations their tool calls need, and hand work off at dispatch.

## Non-goals

- Live activity. It comes later, so the floor is built on an activity feed that a live source can drive without changing the floor (see Approaches).
- Reviewing a sub-agent run on its own. **The session stays the unit**: one verdict per session, and a sub-agent's failure counts against its session. Stored reviews and failure types keep their shape.
- Replaying many sessions at once. **One session at a time.**
- Platforms other than Claude Code for sessions and built-in agents. Only Claude Code logs are read today.

## Anti-goals

- A floor that freezes on long real-time gaps. Every step plays for a fixed beat.
- Counting one failure twice. *A sub-agent hit an error* goes away once the other checks cover sub-agents.
- Anything uploaded. Everything stays in the browser, as now.

## Approaches

The floor replay was the only real choice. The evals and roster work has one sensible shape: plain functions over a `Trace`.

1. **Activity feed (picked).** The simulation takes events: an agent *arrives* at a station, *works* a step, *leaves*. A replay player turns a trace into those events on a timer. A live source can send the same events later. The demo's scripted loop runs on the same API. The cost is reworking the simulation now so agents can come and go.
2. *Convert a trace to demo-style scripts* with start delays and a "play once" switch. Quickest to build, but agents arriving mid-run would be bolted on, and live would force the rework anyway.
3. *A separate replay screen* with its own renderer. Dropped: it duplicates the floor's drawing, and a replay should look exactly like the floor.

The owner left the how to us, and we picked 1 because live is planned.

## Design

### Shared: who started whom

`SubAgent` gains:
- `parent`: `'main'` or the id of the agent whose log holds the spawning call
- `callId`: the `tool_use` id of that `Task`/`Agent` call

`parseClaudeSession` reads `callId` from the sub-agent's `.meta.json` (`toolUseId`). It falls back to a main-log `toolUseResult.agentId` that matches the sub-agent id. `parent` is whichever agent's steps hold a `tool_call` with that `callId`, else `'main'`. The task line is the meta `description`, else the call's `input.description`.

Traces stored before this change have neither field. Every reader treats a missing `parent` as `'main'`, and matches the spawn call by description when `callId` is missing. Re-picking the folder refreshes them.

`agentLabel(trace, id)` reads `Main agent` for main and `Explore · Explore AgentsDeck architecture` (type · task) for a sub-agent.

### Evals

- Checks run on one agent's steps: `run(t, agent)`. A session's result for a check is the earliest failure across its agents, and its `why` names the agent when it isn't main.
  - *A tool call failed*, *Retried the same thing 3+ times* and *Ended without a final reply* now cover every agent.
  - *You rejected or stopped it* stays session-wide, since only the person rejects.
  - *A sub-agent hit an error* is removed. Its `CheckId` goes, and the demo traces' comments are updated.
- `agentResults(trace)` returns each agent's check results. Report gets `byAgent`: one row per agent type (`Main agent`, `general-purpose`, `Explore`, custom types), with runs, failed runs and a pass rate. A run passes when every check passes on its own steps.
- Overview: a **By agent** card under Process checks, styled like the checks list.
- Trace view: an **Agent** select above the steps, with *All agents* first. Picking one shows only that agent's steps, and the failing-step highlight still works.

### Roster

- The merger adds Claude Code's built-in sub-agents whenever Claude Code is among the platforms: `general-purpose`, `Explore`, `Plan`. They sit at L2 next to custom agents, each with a one-line description and origin `{ platform: 'claude-code', path: '' }`. A window shows *Built into Claude Code* in place of a file path. A custom agent with the same id wins.
- Session stats: Root passes the loaded traces to App. For a connected project, sessions match by `projectMatches(cwd, project)`. The main Claude Code agent's runs are those sessions, and a sub-agent's runs are the sub-agents whose `type` equals its id. `AgentStats` gains `runs`, `passRate` and `recent` (up to 5 `{ traceId, task, pass }`). The agent window shows these, and **Open in evals** opens the session there.
- Demo team: two sub-agent types at L1, `general-purpose` and `Explore`, with stats from the demo traces. They show the feature before anything is connected.

### Floor replay

- **Feed API** on `Simulation`: `arrive(agent, station)`, `work(id, step)`, `leave(id)`, with seats and walking as today. A `ScriptedDriver` keeps the demo's looping behaviour on top of it, and the demo floor looks the same as before.
- **Replay player** (`src/sim/replay.ts`): a `Trace` plus check results go in, and timed feed events come out.
  - Tool → station: `Read`/`Grep`/`Glob`/`NotebookRead` → archive; `Edit`/`Write`/`MultiEdit`/`NotebookEdit` → editor; `Bash`/`PowerShell` → terminal; `WebFetch`/`WebSearch`/`mcp__*` → web; `TodoWrite`/`EnterPlanMode`/`ExitPlanMode` → planning; `Skill` → the skill's rack room (stateful when the rack is `sf`, else stateless); `Task`/`Agent` → dispatch; anything else → terminal.
  - Each tool call plays for 3 simulated seconds, and a reply is a short log line where the agent stands.
  - An agent starts its next step only once every step with an earlier real timestamp has started. That keeps real order and real parallelism without real gaps.
  - A sub-agent arrives at dispatch when its spawning call plays, and leaves from dispatch after its last step with a "Handed back" log line.
  - Steps that are a failing check's step are flagged `bad`: drawn red on the agent and in its log.
- **UI:** a **Play on the floor** button in the evals trace screen switches to `#axon` and starts the replay. Meanwhile:
  - the floor shows only the replayed agents
  - the side panel lists them
  - Pause, 1× and 3× work as usual
  - a bar above the floor reads "Replaying: *session title*", with **Replay** and **Back to evals**
  - when the replay ends the bar stays, and leaving it returns the floor to the demo team or the connected project
- A connected project's floor uses this too, so the "Agents will walk the floor once live activity can be connected" line changes to point at replays.

## Delivery

One PR each, opened against `main` in this order, each merged when CI is green:

1. This design and the glossary entries.
2. Evals: parent links, per-agent checks, By agent card, agent filter.
3. Roster: built-in sub-agents, session stats, demo sub-agents.
4. Floor: the feed API on `Simulation`, with the demo moved onto it and no visible change.
5. Floor: the replay player, Play on the floor, README.

## Left to the builder

Exact CSS, copy beyond the strings above, how the red `bad` mark is drawn, and the beat length if 3 s feels wrong once it's on screen.
