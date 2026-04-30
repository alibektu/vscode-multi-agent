# Claude Agent Hub

VS Code extension for multi-agent orchestration using Claude Code CLI sessions.

## Architecture

- `src/extension.ts` — Extension entry point, registers all commands
- `src/storage/storage.ts` — File-based persistence (~/.claude-agent-hub/)
- `src/session/session-manager.ts` — Manages VS Code terminal instances running `claude`
- `src/tree/tree-provider.ts` — Sidebar tree view (projects -> sessions)
- `src/types.ts` — Shared type definitions

## Key Concepts

- **Project** — Groups related sessions (e.g. "Job Scheduling Service")
- **Session** — A specialist Claude Code instance with persistent memory and a role
- **Memory** — Markdown files with frontmatter, persisted across context clears
- **Context Clear** — Restart the terminal but re-inject memory, so the agent retains knowledge

## Development

```bash
npm run compile   # Build
npm run watch     # Watch mode
# Press F5 in VS Code to launch Extension Development Host
```

## Data Storage

All data lives in `~/.claude-agent-hub/`:
```
projects.json                    # Project index
projects/<id>/project.json       # Project metadata
projects/<id>/sessions/<id>/     # Session dir
  session.json                   # Session metadata
  memory/MEMORY.md               # Memory index
  memory/*.md                    # Individual memory files
```
