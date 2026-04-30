import * as vscode from "vscode";
import * as fs from "fs";
import * as path from "path";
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

    const systemPrompt = this.storage.buildSystemPrompt(
      session.projectId,
      session.id
    );

    const terminalName = session.worktree
      ? `🤖 ${session.name} [${session.worktree.branch}]`
      : `🤖 ${session.name}`;

    const terminal = vscode.window.createTerminal({
      name: terminalName,
      cwd: workingDir,
    });

    this.terminals.set(key, terminal);
    terminal.show();

    const claudeCmd = this.buildClaudeCommand(session, systemPrompt, workingDir);
    terminal.sendText(claudeCmd);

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

    this.storage.recalculateMeta(session.projectId, session.id);
    await this.startSession(session, fallbackDir);
  }

  isSessionActive(projectId: string, sessionId: string): boolean {
    return this.terminals.has(`${projectId}/${sessionId}`);
  }

  private buildClaudeCommand(
    session: Session,
    systemPrompt: string,
    workingDir: string
  ): string {
    if (!systemPrompt) return "claude";

    const promptFile = path.join(workingDir, `.claude-agent-hub-prompt-${session.id}.md`);
    fs.writeFileSync(promptFile, systemPrompt);

    return `claude --system-prompt "$(cat '${promptFile}')"`;
  }

  dispose(): void {
    for (const terminal of this.terminals.values()) {
      terminal.dispose();
    }
    this.terminals.clear();
  }
}
