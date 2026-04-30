import * as vscode from "vscode";
import { Storage } from "../storage/storage";
import { Project, Session } from "../types";

type TreeNode = ProjectNode | SessionNode;

interface ProjectNode {
  type: "project";
  project: Project;
}

interface SessionNode {
  type: "session";
  session: Session;
  projectId: string;
}

export class ProjectTreeProvider implements vscode.TreeDataProvider<TreeNode> {
  private _onDidChangeTreeData = new vscode.EventEmitter<TreeNode | undefined>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private storage: Storage) {}

  refresh(): void {
    this._onDidChangeTreeData.fire(undefined);
  }

  getTreeItem(element: TreeNode): vscode.TreeItem {
    if (element.type === "project") {
      return this.buildProjectItem(element.project);
    }
    return this.buildSessionItem(element.session);
  }

  getChildren(element?: TreeNode): TreeNode[] {
    if (!element) {
      return this.storage.listProjects().map((project) => ({
        type: "project" as const,
        project,
      }));
    }

    if (element.type === "project") {
      return this.storage.listSessions(element.project.id).map((session) => ({
        type: "session" as const,
        session,
        projectId: element.project.id,
      }));
    }

    return [];
  }

  private buildProjectItem(project: Project): vscode.TreeItem {
    const item = new vscode.TreeItem(
      project.name,
      vscode.TreeItemCollapsibleState.Expanded
    );
    item.contextValue = "project";
    item.iconPath = new vscode.ThemeIcon("folder");
    item.description = `${project.sessions.length} sessions`;
    return item;
  }

  private buildSessionItem(session: Session): vscode.TreeItem {
    const item = new vscode.TreeItem(
      session.name,
      vscode.TreeItemCollapsibleState.None
    );
    item.contextValue = session.worktree ? "session-worktree" : "session";

    const worktreeTag = session.worktree ? ` [${session.worktree.branch}]` : "";
    item.description = `${session.role}${worktreeTag}`;

    const statusIcon = this.getStatusIcon(session.status);
    item.iconPath = new vscode.ThemeIcon(statusIcon);

    item.command = {
      command: "claudeAgentHub.startSession",
      title: "Start Session",
      arguments: [session],
    };

    const memories = this.storage.getSessionMemories(session.projectId, session.id);
    const depCount = session.dependsOn?.length ?? 0;
    const parts = [`${session.name} — ${session.role}`];
    if (memories.length > 0) parts.push(`${memories.length} memories`);
    if (depCount > 0) parts.push(`depends on ${depCount} session(s)`);
    if (session.worktree) parts.push(session.worktree.branch);
    item.tooltip = parts.join("\n");

    return item;
  }

  private getStatusIcon(status: Session["status"]): string {
    switch (status) {
      case "active":
        return "circle-filled";
      case "idle":
        return "circle-outline";
      case "archived":
        return "archive";
    }
  }
}
