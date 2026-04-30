import * as vscode from "vscode";
import * as cp from "child_process";
import * as path from "path";
import * as fs from "fs";
import { Session, WorktreeInfo } from "../types";
import { Storage } from "../storage/storage";

export class WorktreeManager {
  private storage: Storage;

  constructor(storage: Storage) {
    this.storage = storage;
  }

  async createWorktree(session: Session): Promise<WorktreeInfo> {
    const repoRoot = await this.getRepoRoot();
    if (!repoRoot) {
      throw new Error("No git repository found in the current workspace.");
    }

    const worktreesBase = path.join(repoRoot, ".worktrees");
    fs.mkdirSync(worktreesBase, { recursive: true });

    const worktreePath = path.join(worktreesBase, `${session.projectId}--${session.id}`);
    const branch = `agent/${session.projectId}/${session.id}`;

    if (fs.existsSync(worktreePath)) {
      return { path: worktreePath, branch };
    }

    await this.exec(`git worktree add -b "${branch}" "${worktreePath}"`, repoRoot);

    const info: WorktreeInfo = { path: worktreePath, branch };
    session.worktree = info;
    this.storage.updateSession(session);

    return info;
  }

  async removeWorktree(session: Session): Promise<void> {
    if (!session.worktree) return;

    const repoRoot = await this.getRepoRoot();
    if (!repoRoot) return;

    try {
      await this.exec(`git worktree remove "${session.worktree.path}" --force`, repoRoot);
    } catch {
      if (fs.existsSync(session.worktree.path)) {
        fs.rmSync(session.worktree.path, { recursive: true });
        await this.exec("git worktree prune", repoRoot);
      }
    }

    try {
      await this.exec(`git branch -D "${session.worktree.branch}"`, repoRoot);
    } catch {
      // Branch may already be gone
    }

    session.worktree = undefined;
    this.storage.updateSession(session);
  }

  async listWorktrees(): Promise<string> {
    const repoRoot = await this.getRepoRoot();
    if (!repoRoot) return "No git repository found.";
    return this.exec("git worktree list", repoRoot);
  }

  getWorktreePath(session: Session): string | undefined {
    return session.worktree?.path;
  }

  private async getRepoRoot(): Promise<string | undefined> {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!workspaceFolder) return undefined;

    try {
      const root = await this.exec("git rev-parse --show-toplevel", workspaceFolder);
      return root.trim();
    } catch {
      return undefined;
    }
  }

  private exec(command: string, cwd: string): Promise<string> {
    return new Promise((resolve, reject) => {
      cp.exec(command, { cwd }, (error, stdout, stderr) => {
        if (error) {
          reject(new Error(stderr || error.message));
        } else {
          resolve(stdout);
        }
      });
    });
  }
}
