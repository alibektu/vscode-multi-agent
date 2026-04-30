import * as vscode from "vscode";
import { Storage } from "./storage/storage";
import { SessionManager } from "./session/session-manager";
import { WorktreeManager } from "./session/worktree-manager";
import { ProjectTreeProvider } from "./tree/tree-provider";
import { MemoryViewerPanel } from "./webview/memory-viewer";

export function activate(context: vscode.ExtensionContext) {
  const storage = new Storage();
  const sessionManager = new SessionManager(storage);
  const worktreeManager = new WorktreeManager(storage);
  const treeProvider = new ProjectTreeProvider(storage);

  vscode.window.registerTreeDataProvider("claudeAgentHub.projectTree", treeProvider);

  context.subscriptions.push(
    vscode.commands.registerCommand("claudeAgentHub.createProject", async () => {
      const name = await vscode.window.showInputBox({
        prompt: "Project name",
        placeHolder: "e.g. Job Scheduling Service",
      });
      if (!name) return;

      const description = await vscode.window.showInputBox({
        prompt: "Project description (optional)",
      });

      storage.createProject(name, description || undefined);
      treeProvider.refresh();
      vscode.window.showInformationMessage(`Project "${name}" created.`);
    }),

    vscode.commands.registerCommand("claudeAgentHub.createSession", async () => {
      const projects = storage.listProjects();
      if (projects.length === 0) {
        vscode.window.showWarningMessage("Create a project first.");
        return;
      }

      const projectPick = await vscode.window.showQuickPick(
        projects.map((p) => ({ label: p.name, id: p.id })),
        { placeHolder: "Select project" }
      );
      if (!projectPick) return;

      const name = await vscode.window.showInputBox({
        prompt: "Session name",
        placeHolder: "e.g. Kafka Expert",
      });
      if (!name) return;

      const role = await vscode.window.showInputBox({
        prompt: "Session role / focus area",
        placeHolder: "e.g. Research Kafka consumer groups and build the consumer service",
      });
      if (!role) return;

      storage.createSession(projectPick.id, name, role);
      treeProvider.refresh();
      vscode.window.showInformationMessage(`Session "${name}" created.`);
    }),

    vscode.commands.registerCommand(
      "claudeAgentHub.startSession",
      async (sessionOrNode?: any) => {
        let session = sessionOrNode;

        if (!session || session.type === "session") {
          if (session?.type === "session") {
            session = session.session;
          } else {
            session = await pickSession(storage);
          }
        }

        if (!session) return;

        const workingDir =
          vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || process.cwd();

        await sessionManager.startSession(session, workingDir);
        treeProvider.refresh();
      }
    ),

    vscode.commands.registerCommand("claudeAgentHub.clearContext", async () => {
      const session = await pickSession(storage);
      if (!session) return;

      const workingDir =
        vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || process.cwd();

      await sessionManager.clearContext(session, workingDir);
      treeProvider.refresh();
      vscode.window.showInformationMessage(
        `Context cleared for "${session.name}". Memory preserved.`
      );
    }),

    vscode.commands.registerCommand("claudeAgentHub.viewMemory", async () => {
      const session = await pickSession(storage);
      if (!session) return;

      MemoryViewerPanel.show(session, storage, context.extensionUri);
    }),

    vscode.commands.registerCommand("claudeAgentHub.shareMemory", async () => {
      const projects = storage.listProjects();
      if (projects.length === 0) return;

      const sourceSession = await pickSession(storage, "Source session (copy FROM)");
      if (!sourceSession) return;

      const targetSession = await pickSession(storage, "Target session (copy TO)");
      if (!targetSession) return;

      const memories = storage.getSessionMemories(
        sourceSession.projectId,
        sourceSession.id
      );
      if (memories.length === 0) {
        vscode.window.showInformationMessage("Source session has no memories.");
        return;
      }

      const picks = await vscode.window.showQuickPick(
        memories.map((m) => ({ label: m.name, description: m.description, memory: m })),
        { canPickMany: true, placeHolder: "Select memories to share" }
      );
      if (!picks || picks.length === 0) return;

      for (const pick of picks) {
        storage.addMemory(
          targetSession.projectId,
          targetSession.id,
          pick.memory.name,
          pick.memory.description,
          pick.memory.type,
          pick.memory.content
        );
      }

      vscode.window.showInformationMessage(
        `Shared ${picks.length} memories to "${targetSession.name}".`
      );
    }),

    vscode.commands.registerCommand("claudeAgentHub.createWorktree", async () => {
      const session = await pickSession(storage);
      if (!session) return;

      if (session.worktree) {
        vscode.window.showInformationMessage(
          `Session "${session.name}" already has a worktree at ${session.worktree.path}`
        );
        return;
      }

      try {
        const info = await worktreeManager.createWorktree(session);
        treeProvider.refresh();
        vscode.window.showInformationMessage(
          `Worktree created: ${info.branch} at ${info.path}`
        );
      } catch (err) {
        vscode.window.showErrorMessage(
          `Failed to create worktree: ${err instanceof Error ? err.message : err}`
        );
      }
    }),

    vscode.commands.registerCommand("claudeAgentHub.removeWorktree", async () => {
      const session = await pickSession(storage);
      if (!session) return;

      if (!session.worktree) {
        vscode.window.showInformationMessage(
          `Session "${session.name}" has no worktree.`
        );
        return;
      }

      const confirm = await vscode.window.showWarningMessage(
        `Remove worktree for "${session.name}"? Branch: ${session.worktree.branch}`,
        { modal: true },
        "Remove"
      );
      if (confirm !== "Remove") return;

      try {
        await worktreeManager.removeWorktree(session);
        treeProvider.refresh();
        vscode.window.showInformationMessage("Worktree removed.");
      } catch (err) {
        vscode.window.showErrorMessage(
          `Failed to remove worktree: ${err instanceof Error ? err.message : err}`
        );
      }
    }),

    vscode.commands.registerCommand("claudeAgentHub.addDependency", async () => {
      const session = await pickSession(storage, "Select session to add dependency TO");
      if (!session) return;

      const siblings = storage.listSessions(session.projectId).filter(
        (s) => s.id !== session.id
      );
      if (siblings.length === 0) {
        vscode.window.showWarningMessage("No other sessions in this project.");
        return;
      }

      const existing = new Set(session.dependsOn ?? []);
      const available = siblings.filter((s) => !existing.has(s.id));
      if (available.length === 0) {
        vscode.window.showInformationMessage("Already depends on all sibling sessions.");
        return;
      }

      const picks = await vscode.window.showQuickPick(
        available.map((s) => ({ label: s.name, description: s.role, id: s.id })),
        { canPickMany: true, placeHolder: "Select sessions to depend on (inherits their memory)" }
      );
      if (!picks || picks.length === 0) return;

      const depChainDepth = getDepthOf(session.id, session.projectId, storage);
      for (const pick of picks) {
        const targetDepth = getDepthOf(pick.id, session.projectId, storage);
        if (depChainDepth + targetDepth + 1 > 3) {
          vscode.window.showWarningMessage(
            `Cannot add "${pick.label}" — would exceed max dependency depth of 3.`
          );
          continue;
        }
        if (!session.dependsOn) session.dependsOn = [];
        session.dependsOn.push(pick.id);
      }

      storage.updateSession(session);
      treeProvider.refresh();
      vscode.window.showInformationMessage(
        `Dependencies updated for "${session.name}".`
      );
    }),

    vscode.commands.registerCommand("claudeAgentHub.removeDependency", async () => {
      const session = await pickSession(storage, "Select session to remove dependency FROM");
      if (!session) return;

      if (!session.dependsOn || session.dependsOn.length === 0) {
        vscode.window.showInformationMessage(`"${session.name}" has no dependencies.`);
        return;
      }

      const depSessions = session.dependsOn
        .map((id) => storage.getSession(session.projectId, id))
        .filter((s): s is NonNullable<typeof s> => s !== undefined);

      const picks = await vscode.window.showQuickPick(
        depSessions.map((s) => ({ label: s.name, id: s.id })),
        { canPickMany: true, placeHolder: "Select dependencies to remove" }
      );
      if (!picks || picks.length === 0) return;

      const toRemove = new Set(picks.map((p) => p.id));
      session.dependsOn = session.dependsOn.filter((id) => !toRemove.has(id));
      if (session.dependsOn.length === 0) session.dependsOn = undefined;

      storage.updateSession(session);
      treeProvider.refresh();
      vscode.window.showInformationMessage("Dependencies removed.");
    }),

    vscode.commands.registerCommand("claudeAgentHub.deleteProject", async () => {
      const projects = storage.listProjects();
      const pick = await vscode.window.showQuickPick(
        projects.map((p) => ({ label: p.name, id: p.id })),
        { placeHolder: "Select project to delete" }
      );
      if (!pick) return;

      const confirm = await vscode.window.showWarningMessage(
        `Delete project "${pick.label}" and all its sessions?`,
        { modal: true },
        "Delete"
      );
      if (confirm !== "Delete") return;

      storage.deleteProject(pick.id);
      treeProvider.refresh();
    }),

    vscode.commands.registerCommand("claudeAgentHub.deleteSession", async () => {
      const session = await pickSession(storage);
      if (!session) return;

      const confirm = await vscode.window.showWarningMessage(
        `Delete session "${session.name}" and all its memory?`,
        { modal: true },
        "Delete"
      );
      if (confirm !== "Delete") return;

      if (session.worktree) {
        await worktreeManager.removeWorktree(session);
      }
      storage.deleteSession(session.projectId, session.id);
      treeProvider.refresh();
    })
  );

  context.subscriptions.push({ dispose: () => sessionManager.dispose() });
}

async function pickSession(storage: Storage, placeholder?: string) {
  const projects = storage.listProjects();
  const allSessions = projects.flatMap((p) =>
    storage.listSessions(p.id).map((s) => ({
      label: s.name,
      description: `${p.name} — ${s.role}`,
      session: s,
    }))
  );

  if (allSessions.length === 0) {
    vscode.window.showWarningMessage("No sessions found. Create one first.");
    return undefined;
  }

  const pick = await vscode.window.showQuickPick(allSessions, {
    placeHolder: placeholder ?? "Select session",
  });
  return pick?.session;
}

function getDepthOf(sessionId: string, projectId: string, storage: Storage): number {
  const visited = new Set<string>();
  let maxDepth = 0;

  function walk(id: string, depth: number): void {
    if (visited.has(id) || depth > 3) return;
    visited.add(id);
    if (depth > maxDepth) maxDepth = depth;

    const s = storage.getSession(projectId, id);
    if (s?.dependsOn) {
      for (const dep of s.dependsOn) {
        walk(dep, depth + 1);
      }
    }
  }

  walk(sessionId, 0);
  return maxDepth;
}

export function deactivate() {}
