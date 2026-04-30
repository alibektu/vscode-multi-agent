import * as vscode from "vscode";
import { Session } from "../types";
import { Storage } from "../storage/storage";

export class SessionManager {
  private terminals: Map<string, vscode.Terminal> = new Map();
  private storage: Storage;

  constructor(storage: Storage) {
    this.storage = storage;

    vscode.window.onDidCloseTerminal((terminal) => {
      for (const [key, t] of this.terminals) {
        if (t === terminal) {
          this.terminals.delete(key);
          const [projectId, sessionId] = key.split("/");
          const session = this.storage.getSession(projectId, sessionId);
          if (session) {
            session.status = "idle";
            this.storage.updateSession(session);
          }
          break;
        }
      }
    });
  }

  async startSession(session: Session, fallbackDir: string): Promise<void> {
    const key = `${session.projectId}/${session.id}`;

    if (this.terminals.has(key)) {
      const existing = this.terminals.get(key)!;
      existing.show();
      return;
    }

    const workingDir = session.worktree?.path ?? fallbackDir;

    const memoryContent = this.storage.getMemoryWithDependencies(
      session.projectId,
      session.id
    );

    const env: Record<string, string> = {};
    if (memoryContent) {
      env["CLAUDE_AGENT_HUB_MEMORY"] = memoryContent;
    }

    const terminalName = session.worktree
      ? `🤖 ${session.name} [${session.worktree.branch}]`
      : `🤖 ${session.name}`;

    const terminal = vscode.window.createTerminal({
      name: terminalName,
      cwd: workingDir,
      env,
    });

    this.terminals.set(key, terminal);
    terminal.show();

    const claudeArgs = this.buildClaudeCommand(session, memoryContent);
    terminal.sendText(claudeArgs);

    session.status = "active";
    session.lastActiveAt = new Date().toISOString();
    this.storage.updateSession(session);
  }

  async clearContext(session: Session, fallbackDir: string): Promise<void> {
    const key = `${session.projectId}/${session.id}`;
    const existing = this.terminals.get(key);

    if (existing) {
      existing.dispose();
      this.terminals.delete(key);
    }

    await this.startSession(session, fallbackDir);
  }

  isSessionActive(projectId: string, sessionId: string): boolean {
    return this.terminals.has(`${projectId}/${sessionId}`);
  }

  private buildClaudeCommand(session: Session, memoryContent: string): string {
    let cmd = "claude";

    if (memoryContent) {
      const escaped = memoryContent.replace(/'/g, "'\\''");
      cmd += ` --system-prompt '${escaped}'`;
    }

    return cmd;
  }

  dispose(): void {
    for (const terminal of this.terminals.values()) {
      terminal.dispose();
    }
    this.terminals.clear();
  }
}
