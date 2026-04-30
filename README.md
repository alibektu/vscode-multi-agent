# Claude Agent Hub

A VS Code extension for managing multiple persistent Claude Code agent sessions. Each session is a specialist that accumulates knowledge over time, shares it with other sessions, and retains memory across context clears.

## Installation

```bash
cd /Users/alibek.taalaibek/code/vscode-multi-agent
npm install
```

**To run in development:** Open this folder in VS Code, press `F5` to launch the Extension Development Host. All features are available in that window.

**To install permanently:**
```bash
npm run compile
npx vsce package
code --install-extension claude-agent-hub-0.1.0.vsix
```

## Core Concepts

| Concept | What it is |
|---------|-----------|
| **Project** | A high-level goal (e.g. "Job Scheduling Service"). Groups related sessions. |
| **Session** | A specialist agent with a role (e.g. "Kafka Expert"). Long-lived — accumulates knowledge. |
| **Memory** | Persistent knowledge files. Survives context clears. The agent's learned expertise. |
| **Context Clear** | Restart the conversation but keep all memory. Agent starts fresh but still "knows" everything. |
| **Dependency** | Session B depends on Session A — B inherits A's active memories automatically. |
| **Worktree** | An isolated git branch + directory for a session, so agents don't conflict. |

### Memory is NOT the conversation

| | Context (conversation) | Memory |
|---|---|---|
| Lifetime | Dies when terminal closes | Persists forever |
| Size | Limited by model window | Grows, managed by token budget |
| Contents | Raw chat messages | Distilled, curated knowledge |

## Quick Start

### 1. Create a project

`Cmd+Shift+P` → `Claude Agent Hub: Create Project`

```
Name: Job Scheduling Service
Description: Kafka-based job scheduler with EKS deployment
```

### 2. Create sessions (specialists)

`Cmd+Shift+P` → `Claude Agent Hub: Create Session`

```
Project: Job Scheduling Service
Name: Kafka Expert
Role: Research Kafka consumer groups, partition strategies, and build the consumer service
```

Repeat for other specialists:
```
Name: Infra/Deploy
Role: Handle EKS deployment, Helm charts, and CI/CD pipeline

Name: Integration
Role: Connect the Kafka consumer to deployment, run end-to-end tests
```

### 3. Start a session

`Cmd+Shift+P` → `Claude Agent Hub: Start Session` → pick "Kafka Expert"

A terminal opens: `🤖 Kafka Expert`

Claude starts with:
- All the session's active memories (if any from prior runs)
- Instructions on how to write new memories
- Any inherited memories from dependencies

Now interact with Claude normally. Ask it to research, write code, etc.

### 4. Let the agent accumulate knowledge

As the agent works, it writes memory files automatically. For example, after researching Kafka:

```markdown
# File: ~/.claude-agent-hub/projects/job-scheduling-service/sessions/kafka-expert/memory/consumer-groups.md
---
name: Kafka Consumer Groups
description: How partition assignment and rebalancing works
type: knowledge
status: active
created: 2026-04-30T21:15:00.000Z
lastUsed: 2026-04-30T21:15:00.000Z
---

Consumer groups distribute partitions across consumers. Key behaviors:
- Partitions assigned exclusively (one consumer per partition)
- Rebalancing triggers: member join/leave, topic metadata change
- Strategies: eager (stop-the-world) vs cooperative (incremental)
- Offset commit: auto (at-least-once) vs manual (exactly-once with idempotency)
```

### 5. Clear context when needed

`Cmd+Shift+P` → `Claude Agent Hub: Clear Session Context`

The terminal restarts. All memory is re-injected. The agent doesn't remember the *conversation*, but it remembers all the *knowledge*.

Use this when:
- The context window is getting long/slow
- You want to switch tasks within the same domain
- The agent got confused and you want a fresh start

### 6. Wire up dependencies

`Cmd+Shift+P` → `Claude Agent Hub: Add Session Dependency`

```
Session: Integration
Depends on: [Kafka Expert, Infra/Deploy]
```

Now when you start "Integration", its prompt includes:

```markdown
# Your Session Memory
(Integration's own memories)

---

# Inherited from: Kafka Expert
## Kafka Consumer Groups
Consumer groups distribute partitions...

## Error Handling Patterns
Use dead letter queues for...

---

# Inherited from: Infra/Deploy
## EKS Deployment Pattern
Helm chart structure for our cluster...
```

The Integration agent knows everything the other two learned — without you re-explaining it.

## Features

### Memory Viewer

`Cmd+Shift+P` → `Claude Agent Hub: View Session Memory`

Opens a webview panel showing:

```
┌─────────────────────────────────────────────────────────┐
│  Kafka Expert                                           │
│  Research Kafka consumer groups...          [Refresh] [+ Add Memory]
│                                                         │
│  Token Budget                                           │
│  ████████████░░░░░░░░  12,340 / 25,000 tokens (49%)    │
│                                                         │
│  [5 active] [2 archived] [6 knowledge] [1 references]  │
│                                                         │
│  ── Active Memories ──────────────────────────────────  │
│                                                         │
│  [KNOWLEDGE] Kafka Consumer Groups     [Edit][Archive][Delete]
│  How partition assignment and rebalancing works         │
│  Created: 2026-04-30 | Last used: 2026-05-01          │
│  ┌──────────────────────────────────────────┐          │
│  │ Consumer groups distribute partitions... │          │
│  └──────────────────────────────────────────┘          │
│                                                         │
│  [REFERENCE] Confluent Docs            [Edit][Archive][Delete]
│  Links to official Kafka documentation                 │
│  ...                                                    │
│                                                         │
│  ── Archived ─────────────────────────────────────────  │
│                                                         │
│  [KNOWLEDGE] Initial Research Notes    [Edit][Activate][Delete]
│  (dimmed, not injected into prompt)                    │
└─────────────────────────────────────────────────────────┘
```

**Actions:**
- **+ Add Memory** — manually add a memory (name, description, type, content)
- **Edit** — opens the raw `.md` file in VS Code's editor
- **Archive** — move from active to archived (stops injecting, frees budget)
- **Activate** — move from archived back to active
- **Delete** — permanently remove
- **Refresh** — reload from disk (picks up agent-written memories)

### Token Budget

Each session has a budget of **25,000 tokens** (~100K characters) for active memories.

- Only **active** memories count against the budget
- The budget bar in the memory viewer shows usage: green (<60%) → orange (60-80%) → red (>80%)
- When approaching the limit, archive old memories you no longer need daily

Rule of thumb: 15-20 concise memory files is ideal. Each should be under 2KB.

### Dependency Graph

Sessions can depend on other sessions within the same project. Dependencies are transitive up to depth 3.

```
Parent (has memories A, B, C)
└── Child_1 (depends on Parent)
    │   → gets own memories + A, B, C
    └── Child_2 (depends on Child_1)
            → gets own memories + Child_1's memories + A, B, C
```

**Add:** `Cmd+Shift+P` → `Claude Agent Hub: Add Session Dependency`
**Remove:** `Cmd+Shift+P` → `Claude Agent Hub: Remove Session Dependency`

Safeguards:
- Max depth of 3 enforced when adding (won't let you exceed it)
- Circular dependencies prevented
- Only active memories are inherited (not archived ones)

### Git Worktrees

Give a session its own isolated branch so agents working on the same repo don't conflict.

`Cmd+Shift+P` → `Claude Agent Hub: Create Worktree for Session`

```
Creates:
  Branch: agent/job-scheduling-service/kafka-expert
  Directory: .worktrees/job-scheduling-service--kafka-expert
```

When you start that session, the terminal opens in the worktree directory. The agent writes code there without affecting other sessions.

Terminal shows: `🤖 Kafka Expert [agent/job-scheduling-service/kafka-expert]`

**Remove:** `Cmd+Shift+P` → `Claude Agent Hub: Remove Session Worktree`

### Memory Sharing (Manual)

One-time copy of specific memories from one session to another. Unlike dependencies (live link), this is a snapshot.

`Cmd+Shift+P` → `Claude Agent Hub: Share Memory Between Sessions`

```
Source: Kafka Expert
Target: Integration
Select: [Kafka Consumer Groups, Error Handling Patterns]

→ Those 2 memories are copied into Integration's memory directory
```

Use this when you want to share specific pieces without full dependency inheritance.

## Example Workflow: 2-Week Project

```
Week 1, Day 1:
  - Create project "Job Scheduling Service"
  - Create + start "Kafka Expert"
  - Ask: "Research how Kafka consumer groups work, partition strategies,
    and error handling patterns for our use case"
  - Agent researches → writes 5 memory files
  - Clear context

Week 1, Day 2:
  - Start "Kafka Expert" (remembers everything from Day 1)
  - Ask: "Build the consumer service based on what you learned"
  - Agent builds code, writes 3 more memories (implementation patterns)
  - Create + start "Infra/Deploy"
  - Ask: "Learn our EKS deployment patterns from the avdatastream repo"
  - Agent studies deployment manifests → writes 4 memories

Week 1, Day 4:
  - Add dependency: Integration → [Kafka Expert, Infra/Deploy]
  - Create worktree for "Integration"
  - Start "Integration"
  - It already knows Kafka internals + deployment patterns (inherited)
  - Ask: "Deploy the consumer service to our EKS cluster"

Week 2, Day 1:
  - "Kafka Expert" has 22 memories, budget at 78%
  - Open memory viewer → archive 8 early research memories
  - Budget drops to 48%
  - The agent still works well — archived stuff was exploratory, not needed now

Week 2, Day 3:
  - Production issue: consumer lag
  - Start "Kafka Expert" → it remembers all implementation patterns
  - Ask: "Debug why we're seeing consumer lag, based on what you know
    about our partition strategy"
  - Agent diagnoses using its stored knowledge
```

## All Commands

| Command | Description |
|---------|-------------|
| `Claude Agent Hub: Create Project` | New top-level project |
| `Claude Agent Hub: Create Session` | New specialist session in a project |
| `Claude Agent Hub: Start Session` | Open terminal with `claude` + memory |
| `Claude Agent Hub: Clear Session Context` | Restart terminal, preserve memory |
| `Claude Agent Hub: View Session Memory` | Open memory viewer webview |
| `Claude Agent Hub: Share Memory Between Sessions` | Copy specific memories to another session |
| `Claude Agent Hub: Add Session Dependency` | Inherit another session's memories |
| `Claude Agent Hub: Remove Session Dependency` | Stop inheriting |
| `Claude Agent Hub: Create Worktree for Session` | Isolated git branch for the session |
| `Claude Agent Hub: Remove Session Worktree` | Clean up worktree + branch |
| `Claude Agent Hub: Delete Session` | Remove session, memory, and worktree |
| `Claude Agent Hub: Delete Project` | Remove project and all its sessions |

## Data Storage

All data lives in `~/.claude-agent-hub/`:

```
~/.claude-agent-hub/
├── projects.json                           # Project index
└── projects/
    └── <project-id>/
        ├── project.json                    # Name, description, session list
        └── sessions/
            └── <session-id>/
                ├── session.json            # Status, role, deps, worktree info
                └── memory/
                    ├── MEMORY.md           # Index of active memories
                    ├── memory-meta.json    # Token budget tracking
                    ├── <slug>.md           # Individual memory files
                    └── ...
```

## Memory File Format

```markdown
---
name: Kafka Consumer Groups
description: How partition assignment and rebalancing works
type: knowledge
status: active
created: 2026-04-30T21:15:00.000Z
lastUsed: 2026-04-30T21:15:00.000Z
---

Your knowledge content here. Keep it concise — one concept per file, under 2KB.
```

**Fields:**
- `name` — Human-readable title
- `description` — One-line summary (shown in viewer and MEMORY.md index)
- `type` — `knowledge` | `reference` | `feedback`
- `status` — `active` (injected into prompt) | `archived` (kept on disk only)
- `created` — ISO timestamp when written
- `lastUsed` — ISO timestamp when last injected into a session

## Tips

- **Keep memories concise.** One concept per file. Under 2KB. The agent works better with focused knowledge than walls of text.
- **Archive aggressively.** If you haven't needed a memory in a week, archive it. You can always re-activate.
- **Use dependencies over sharing.** Dependencies are live links — when the parent session learns more, the child automatically gets it next time it starts. Sharing is a one-time copy.
- **Clear context regularly.** Long conversations degrade quality. Clear early, clear often. Memory ensures nothing is lost.
- **Let the agent write its own memory.** Don't try to manually capture everything. The agent knows what it learned. Review and archive later.
- **Use worktrees for code-writing sessions.** If two sessions might touch the same files, give them worktrees to avoid conflicts.
