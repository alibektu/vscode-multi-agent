# Claude Agent Hub — Project Context & Spec

## What We're Building

A **VS Code extension** for managing multiple persistent Claude Code agent sessions, organized by project. Think of it as a multi-agent orchestration dashboard where each agent is a specialist that accumulates knowledge over time.

## Core Concepts

### Project
A high-level goal or initiative (e.g., "Job Scheduling Service"). Groups related sessions together.

### Session (Agent)
A specialist within a project. Each session:
- Has a specific domain/focus (e.g., "Kafka Research", "MVP Builder", "Infra/Deploy")
- Is **long-lived** — it accumulates knowledge over time
- Has its own **memory** (persistent knowledge)
- Has its own **context** (conversation window — ephemeral)
- Optionally has its own **git worktree** for code isolation

### Memory
Persistent knowledge that a session accumulates while working. Memory survives context clearing. Examples:
- "Kafka consumer groups work by X, Y, Z"
- "The service uses this pattern for error handling"
- "AWS EKS requires these IAM roles for deployment"

Memory is NOT the conversation history. It's the **distilled knowledge** the agent gathered.

### Context Clearing
Reset the conversation window but **keep the memory**. The agent starts fresh but retains all learned knowledge. This allows:
- Working within context window limits
- Pivoting to a new task while keeping accumulated expertise
- Building on prior knowledge without re-explaining everything

## User Workflow

```
1. Create Project: "Job Scheduling Service"
   │
   ├── Create Session: "Kafka Expert"
   │   ├── Instruction: "Research how Kafka consumer groups work"
   │   ├── Agent works → accumulates knowledge in memory
   │   ├── User reviews → approves knowledge
   │   ├── Clear context (memory preserved)
   │   ├── Instruction: "Build the consumer service based on what you learned"
   │   ├── Agent works with prior knowledge → builds MVP
   │   └── Memory now contains: Kafka internals + implementation patterns
   │
   ├── Create Session: "Infra/Deploy"
   │   ├── Instruction: "Learn about our AWS EKS deployment patterns"
   │   ├── Agent works → accumulates deployment knowledge
   │   ├── Clear context
   │   └── Instruction: "Deploy the Kafka service that Agent 1 built"
   │
   └── Create Session: "Integration"
       └── Gets summaries from both sessions above, builds on top
```

## Key Principles

1. **Memory != Context** — Context is the conversation window (ephemeral, has limits). Memory is learned knowledge (persistent, grows).
2. **Sessions are specialists** — Each deepens expertise in one domain.
3. **Human orchestrates** — User reviews what agents learned, decides readiness, spins up new sessions, routes knowledge between them.
4. **Knowledge flows between sessions** — One session's memory can be shared with or summarized for another.
5. **Sessions don't die** — You don't delete/recreate. You clear context but keep memory. The agent gets smarter iteration by iteration.

## Technical Architecture

### Stack
- **VS Code Extension** (TypeScript)
- **Backend**: Claude Code CLI (`claude` command)
- **Memory storage**: File-based (markdown with frontmatter, like Claude Code's own memory system)
- **Code isolation**: Git worktrees (optional per-session)
- **Runtime**: Node.js 22, npm 10.9

### Extension Location
`/home/ubuntu/code/b_repo/claude-agent-hub/`

### Memory System Design

File-based, inspired by Claude Code's `~/.claude/projects/*/memory/` structure:

```
~/.claude-agent-hub/
├── projects.json                    # Project index
├── projects/
│   ├── job-scheduling-service/
│   │   ├── project.json             # Project metadata
│   │   ├── sessions/
│   │   │   ├── kafka-expert/
│   │   │   │   ├── session.json     # Session metadata (status, created, last active)
│   │   │   │   ├── memory/
│   │   │   │   │   ├── MEMORY.md    # Memory index
│   │   │   │   │   ├── kafka-consumer-groups.md
│   │   │   │   │   ├── implementation-patterns.md
│   │   │   │   │   └── ...
│   │   │   │   └── worktree.json    # Git worktree info (if used)
│   │   │   ├── infra-deploy/
│   │   │   │   ├── session.json
│   │   │   │   ├── memory/
│   │   │   │   │   ├── MEMORY.md
│   │   │   │   │   └── ...
│   │   │   │   └── worktree.json
```

Each memory file follows this format (same as Claude Code):
```markdown
---
name: Kafka Consumer Groups
description: How Kafka consumer groups work — partition assignment, rebalancing, offset management
type: knowledge
---

Consumer groups distribute partitions across consumers...
```

### How Memory Injection Works

When a session starts (or restarts after context clear):
1. Extension reads all memory files for that session
2. Compiles them into a CLAUDE.md or system prompt section
3. Injects into the Claude Code session via:
   - Option A: Create a per-session CLAUDE.md in the worktree/working directory
   - Option B: Pass via `claude --system-prompt` or similar CLI flag
   - Option C: Use Claude Code's `--context` or resume mechanisms

### How Sessions Run

Options to explore:
1. **Terminal-based**: Each session is a VS Code terminal running `claude` — user interacts directly
2. **Headless + UI**: Sessions run via `claude --print` or SDK, extension captures output and displays in webview
3. **Hybrid**: Terminal for interaction, extension for orchestration/memory management

### Git Worktree Integration

When a session needs code isolation:
```bash
git worktree add /path/to/worktrees/<project>/<session> -b <branch-name>
```
- Each session can optionally get its own worktree
- Sessions working on same code area SHOULD get separate worktrees
- Extension manages worktree lifecycle (create on session start, cleanup on session archive)

## VS Code Extension UI

### Sidebar Tree View
```
CLAUDE AGENT HUB
├── 📁 Job Scheduling Service
│   ├── 🟢 Kafka Expert (active, 12 memories)
│   ├── 🟡 Infra/Deploy (idle, 5 memories)
│   └── ⚪ Integration (not started)
├── 📁 Auth Service Migration
│   ├── 🟢 Research (active)
│   └── ⚪ Implementation (not started)
└── [+ New Project]
```

### Session Detail Panel (Webview)
- Session status & metadata
- Memory list (clickable, editable)
- Action buttons: Start, Clear Context, View Memory, Share Memory To...
- Knowledge summary (auto-generated from memory files)
- Activity log / last instructions given

### Commands
- `Claude Agent Hub: Create Project`
- `Claude Agent Hub: Create Session`
- `Claude Agent Hub: Clear Session Context`
- `Claude Agent Hub: View Session Memory`
- `Claude Agent Hub: Share Memory Between Sessions`
- `Claude Agent Hub: Create Worktree for Session`
- `Claude Agent Hub: Archive Session`

## Implementation Phases

### Phase 1 — MVP
- Project & session CRUD (create, list, delete)
- File-based memory storage
- Sidebar tree view (projects → sessions with status)
- Manual memory editing (open memory files in editor)
- Start session = open terminal with `claude` in correct working directory with memory injected via CLAUDE.md
- Clear context = restart terminal, re-inject memory

### Phase 2 — Knowledge Management
- Memory viewer/editor webview panel
- Auto-summarize session knowledge
- Share/copy memory between sessions
- Search across all memories
- Memory tagging and categorization

### Phase 3 — Git Worktree Integration
- Auto-create worktrees per session
- Branch management per session
- Worktree cleanup on session archive

### Phase 4 — Advanced Orchestration
- Session templates (pre-configured specialist types)
- Dependency graph between sessions
- Auto-inject relevant memories from other sessions
- Session status monitoring (detect when agent is done/stuck)
- Notification when session completes a task

### Phase 5 — Database Backend (if files don't scale)
- Migrate from markdown files to SQLite or similar
- Full-text search over knowledge
- Knowledge graph / relationships between concepts
- Vector embeddings for semantic memory retrieval

## Environment Details

- **OS**: Linux (Ubuntu, AWS)
- **Node.js**: v22.16.0
- **npm**: 10.9.2
- **yarn**: 1.22.22
- **Claude Code CLI**: installed and available as `claude`
- **Git**: available with worktree support
- **No existing VS Code extension code** — building from scratch
- **Working repos**: primarily in `/home/ubuntu/code/b_repo/` (multiple repos: woven-togo, avdatastream, etc.)

## Key Technical Decisions To Make

1. **How to manage Claude Code sessions** — Terminal instances vs headless processes vs SDK?
2. **Memory injection mechanism** — CLAUDE.md per worktree vs CLI flags vs other?
3. **Session state tracking** — How to know if a session is "active", "idle", "done"?
4. **Cross-session knowledge sharing** — Copy files? Symlinks? Aggregated CLAUDE.md?
5. **Worktree management** — Auto-create or manual? One per session always, or optional?

## Related: Claude Code's Memory System (Reference)

Claude Code stores memory in:
```
~/.claude/projects/<encoded-path>/memory/
├── MEMORY.md          # Index file (loaded into context automatically)
├── user_role.md       # Individual memory files
├── feedback_*.md
├── project_*.md
└── reference_*.md
```

Each file has frontmatter:
```markdown
---
name: <name>
description: <one-line description>
type: <user|feedback|project|reference>
---
<content>
```

We'll extend this with a `knowledge` type for agent-learned information and wrap it in a project/session hierarchy.
