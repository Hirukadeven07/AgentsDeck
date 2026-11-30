# Glossary

The words AgentsDeck uses for its own ideas. Use them as written here in code, issues and pull requests.

## The model

- **Agent floor**: the office layer, seen from above with the roof off. Agents walk between **stations** to do the steps of a task. Avoid: map, board.
- **Station**: a room on the agent floor where one kind of work happens (`dispatch`, `terminal`, `editor`, `web`, `archive`, `planning`, plus the two skill rooms). Avoid: zone, area.
- **Skills layer**: the level below the agent floor. It has one **rack** per skill.
- **Rack**: the place a skill appears on the skills layer. It lights up while an agent uses that skill.
- **Stateless skill** (`sl`) / **stateful skill** (`sf`): whether a skill keeps memory between calls. They sit in the left room and the right room of the skills layer.
- **Agent roster**: every agent on steps by **level**, like a group photo.
- **Level**: how much an agent may do. L3 orchestrators, L2 specialists, L1 workers. One level's agents together are a **tier**. Avoid: rank, grade.

## Connecting a project

- **Platform**: the tool or framework a setup was made for, such as Claude Code, Codex, Cursor, GitHub Copilot, Gemini CLI, CrewAI or a cloud service. Avoid: environment, provider, vendor.
- **Source**: where a project's files come from: a local folder, a GitHub repo, or a **manifest** file. A source produces a **file tree**. Avoid: connector, when you mean only this part.
- **File tree**: the read-only list of a project's files that a source hands to the adapters. It skips folders like `node_modules` and limits file sizes.
- **Adapter**: the code for one platform. It reads a file tree and reports the agents and skills it finds there. Avoid: parser, plugin.
- **Discovery**: what one adapter reports for one file tree: agents, skills and MCP servers, each with its platform and the path of the file it came from.
- **Merger**: combines every discovery into one `AgentsDeckData` object. It places agents in tiers, places skills on racks, and merges duplicates.
- **Manifest**: an `agentsdeck.json` file that describes agents and skills directly. It covers any platform that has no adapter yet, including cloud agents.
- **Connected project**: the `AgentsDeckData` built from a user's own source, as opposed to the **demo team** from the mock data.
- **Primary agent**: the agent a platform runs by default, described by an instructions file such as `CLAUDE.md`, `AGENTS.md` or `GEMINI.md`. Shown at L3.
- **Custom agent**: an agent a user defines for a platform, such as a Claude Code subagent in `.claude/agents/`. Shown at L2. Avoid: subagent, except when quoting a platform's own docs.
- **Built-in agent**: a sub-agent type a platform ships, such as Claude Code's `general-purpose`, `Explore` and `Plan`. Shown at L2 beside custom agents.

## AI evals

- **Trace**: one session from start to end. Avoid: run, span.
- **Step**: one message, tool call or tool result in a trace.
- **Sub-agent**: an agent another agent starts during a trace to do one task, such as a Claude Code `Task`/`Agent` call. Its type is a custom or built-in agent. Its steps belong to the trace it ran in.
- **Replay**: a trace acted out on the agent floor, the main agent and its sub-agents walking to the station each step needs.
- **Trace source**: where traces come from: a picked folder of session logs now, a local helper later.
- **Check**: a code rule that returns pass or fail for one trace, with the step that failed.
- **Pass-all rate**: the share of traces that pass every check.
- **Review**: a person's pass/fail verdict and note on one trace.
- **Failure type**: a named group of failed reviews. Together they are the failure taxonomy.
- **Hotspot table**: a table of the last good step against the step where the first failure happened. Avoid: heatmap.
