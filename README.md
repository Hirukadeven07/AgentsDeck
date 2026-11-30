# AgentsDeck

<p align="center">
  <img src="assets/agentsdeck-banner.webp" alt="AgentsDeck" width="100%">
</p>

AgentsDeck shows your AI agents and skills as an architectural model of an office, whatever you build them with: Claude Code, Codex, Cursor, GitHub Copilot, Gemini CLI, Windsurf, Cline, Roo Code, CrewAI, LangGraph, or cloud agents you describe yourself. Agents stand on a roster by level, every skill has its own rack, and a demo team shows how agents walk the floor to do their tasks.

**Open it: [agentsdeck.vercel.app](https://agentsdeck.vercel.app)**

There's nothing to install or sign up for. It works in any modern browser, on a computer or a phone.

It opens on a demo team. Choose **Connect your project** to see your own.

## Connect your project

**Connect your project**, next to the layer toggle, gives you three ways in:

- **GitHub link**: paste a public repository, such as `https://github.com/owner/repo`. A link to a branch or folder works too.
- **Folder on this computer**: pick the folder at the top of your project. You can also pick `~/.claude` or `~/.codex` to see your own agents and skills.
- **Paste a manifest**: paste an [`agentsdeck.json`](docs/manifest.md) for cloud agents, or anything AgentsDeck can't read from files.

AgentsDeck reads these files:

| Built with | Agents | Skills, rules and commands | MCP servers |
| --- | --- | --- | --- |
| Claude Code | `CLAUDE.md`, `.claude/agents/`, plugins | `.claude/skills/`, `.claude/commands/` | `.mcp.json` |
| Codex | `AGENTS.md`, `.codex/agents/*.toml`, roles in `.codex/config.toml` | `.agents/skills/`, `.codex/skills/` | `.codex/config.toml` |
| Cursor | `.cursorrules` and always-on rules, `.cursor/agents/` | `.cursor/rules/`, `.cursor/commands/`, `.cursor/skills/` | `.cursor/mcp.json` |
| GitHub Copilot | `.github/copilot-instructions.md`, `.github/agents/`, `.github/chatmodes/` | `.github/instructions/`, `.github/prompts/`, `.github/skills/` | `.vscode/mcp.json` |
| Gemini CLI | `GEMINI.md`, `.gemini/agents/`, extensions | `.gemini/commands/`, `.gemini/skills/` | `.gemini/settings.json` |
| Windsurf | `.windsurfrules` and always-on rules | `.windsurf/rules/`, `.windsurf/workflows/`, `.windsurf/skills/` | in your own settings, not the project |
| Cline | `.clinerules` and rules without `paths` | rules with `paths`, `.clinerules/workflows/`, `.cline/skills/` | in your own settings, not the project |
| Roo Code | `.roorules`, `.roo/rules/`, custom modes in `.roomodes` | `.roo/rules-<mode>/`, `.roo/commands/`, `.roo/skills/` | `.roo/mcp.json` |
| CrewAI | `config/agents.yaml` (and who runs each task, from `crew.py`) | `config/tasks.yaml` | |
| LangGraph | each graph in `langgraph.json`, with its nodes and `@tool` functions | | |
| Anything else | [`agentsdeck.json`](docs/manifest.md) | [`agentsdeck.json`](docs/manifest.md) | [`agentsdeck.json`](docs/manifest.md) |

`SKILL.md` skills are read wherever they are.

Once connected:

- **The roster** shows your main agents at L3, your custom agents at L2, and CrewAI agents at L1. A Claude Code project also gets the sub-agents Claude Code ships, `general-purpose`, `Explore` and `Plan`, at L2.
- **An agent's window** shows how it did in your sessions once you've connected them in AI evals: how often it was used, how often it passed every check, and its latest tasks. Tap one to open that session in AI evals. Sessions count for a project when their folder has the same name as the project.
- **The skills layer** gives each skill its own rack.
- **A detail window** shows an agent's description, its instructions, and the file it came from. Tap any agent or rack to open it.
- **Big projects** are shown a page at a time.
- **The strip at the top** says what was found and lists any files it couldn't use.

**Live activity is not connected yet**, so your agents wait on the roster rather than walking the floor. You can replay a session that already happened, though: open it in **AI evals** and choose **Play on the floor**.

**Nothing is stored on a server.** A folder's files are read in your browser and never uploaded. A GitHub repository is read straight from GitHub, without signing in. Your browser keeps the connected project until you choose **Back to demo**. A GitHub project can be shared with **Copy link**, which gives an address like `agentsdeck.vercel.app/?repo=owner/repo`.

## What you'll see

The toggle at the top switches between three layers, and the AI evals tab (see below):

- **Agent floor**: the office seen from above at an angle, with the roof off. Agents walk the corridor to whichever station their next tool call needs.
- **Skills layer**: the level below, with two rooms of GPU racks, one skill per rack. Stateless skills are on the left, stateful skills (they keep memory between calls) are on the right. A rack lights up while an agent uses it.
- **Agent roster**: every agent lined up on steps by level, like a group photo. The demo team has L3 orchestrators, L2 specialists and L1 workers.

### Replay a session

**Play on the floor**, on any session in AI evals, acts that session out on the agent floor. The main agent starts at Dispatch, and each tool call sends it to the room that does that work: File archive for reads and searches, Code bench for edits, Terminal desks for shell commands, Web research for fetches and MCP tools, Planning for to-do lists, and the skill rooms for skills. When it hands work to a sub-agent, the sub-agent appears at Dispatch, does its own steps, and comes back to hand its result over before it leaves. Sub-agents that worked at the same time are on the floor together.

Each step plays for a few seconds, however long it really took, so a long wait doesn't freeze the floor. A step that failed a process check shows in red. The bar above the floor lets you play it again, go back to the session in AI evals, or return the floor to what it showed before.

## How to use it

- **Tap anything** (an agent, a room, a rack or a step) to open a detail window with tabs. On a computer it sits in the bottom-right corner of the model. On a phone it slides up from the bottom; drag it down to close it.
- **Follow an agent** by tapping it in the *Agents on the floor* list beside the model.
- **Change the speed** with **Pause**, **1×** and **3×** next to the clock.
- **Share a layer**: the address changes as you switch layers, so a link like [agentsdeck.vercel.app/#skills](https://agentsdeck.vercel.app/#skills) opens straight on that layer.

### Keyboard shortcuts

| Key | What it does |
| --- | --- |
| `1` `2` `3` `4` | Switch to the agent floor, skills layer, agent roster or AI evals |
| `Space` | Pause, or resume at the speed you had before |
| `Esc` | Close the detail window |
| `←` `→` `Home` `End` | Move between the detail window's tabs |

## AI evals

The **AI evals** tab (`#evals`, or key `4`) shows where your agents fail. It reads the session logs Claude Code already writes on your computer. Each session is a **trace**: its messages, tool calls and tool results, in order.

It opens on demo sessions, so you can see how it works. Choose **Connect sessions** to replace them with your own. Once sessions are connected, the button reads **Add sessions**: picking a folder again adds its sessions to the ones you have.

**Pick the folder.** Choose your Claude Code projects folder, `~/.claude/projects`. On Windows that is `C:\Users\<you>\.claude\projects`. On macOS the picker hides `.claude`, so press `Cmd + Shift + .` to show hidden folders. AgentsDeck keeps the newest 500 sessions and skips any log file over 50 MB. A session it can't read, such as one Claude Code is still writing, is skipped and counted, and the rest still load. Pick the folder again to see newer sessions, or to try the skipped ones.

**What it shows:**

- **Two figures.** How many sessions passed every process check, and how many of the sessions you reviewed failed.
- **Four process checks.** Each is a code rule that passes or fails a session, and points to the first step that failed. They are *A tool call failed*, *You rejected or stopped it*, *Retried the same thing 3+ times* and *Ended without a final reply*. Sub-agents (the agents a session hands work to, such as `Explore`) are held to the same checks as the main agent, and a failure names the sub-agent and its task.
- **By agent.** How often each kind of agent passed every check on its own steps: the main agent, then each sub-agent type.
- **Where it breaks.** A table of the last good step against the step where the first failure happened.
- **A review queue** of up to 100 sessions: the ones that failed a check, the longest ones, and a random few, so failures the checks don't describe still turn up. Open one to read it step by step (the **Agent** menu shows one agent's steps at a time), or choose **Play on the floor** to watch it acted out, then mark it pass or fail and add a note. Sessions that failed in the same way can be grouped into **failure types**. Once you have reviewed the whole queue, or there are sessions it left out, **New review queue** picks another. Your reviews are kept.

While you review: `1` is pass, `2` is fail, `D` defers, `N` and `P` move to the next and previous session, and `?` lists the keys.

**What is stored, and where.** The logs are read in your browser, in a Web Worker, and nothing is uploaded. Each session is trimmed and kept in this browser's IndexedDB (`agentsdeck-evals`). Your reviews are kept in this browser's `localStorage` (`agentsdeck:evals`). **Forget sessions** clears the stored sessions from this browser. It keeps your reviews and never touches the log files on disk. **Export reviews** saves your reviews to a file, and **Import reviews** loads them back, to back them up or move them to another browser.

## Coming later

- **Live activity:** your agents walking the floor as they really work, from each tool call they make, and new sessions in AI evals without picking the folder again. A small helper on your computer would send them in the same `Trace` shape the tab already reads.
- **Other platforms' session logs**, such as Codex, in AI evals.
- **An AI judge** for the failures the process checks can't describe.
- **Private repositories**, and agents in your home folder without picking it.

---

Working on the code? See [docs/development.md](docs/development.md).
