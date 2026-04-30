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

export function deactivate() {}
