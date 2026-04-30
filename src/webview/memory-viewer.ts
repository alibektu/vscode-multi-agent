import * as vscode from "vscode";
import { Session, MemoryFile, MemoryMeta } from "../types";
import { Storage } from "../storage/storage";

export class MemoryViewerPanel {
  private static panels: Map<string, MemoryViewerPanel> = new Map();
  private panel: vscode.WebviewPanel;
  private session: Session;
  private storage: Storage;
  private disposables: vscode.Disposable[] = [];

  private constructor(
    panel: vscode.WebviewPanel,
    session: Session,
    storage: Storage
  ) {
    this.panel = panel;
    this.session = session;
    this.storage = storage;

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
    this.panel.webview.onDidReceiveMessage(
      (msg) => this.handleMessage(msg),
      null,
      this.disposables
    );

    this.update();
  }

  static show(
    session: Session,
    storage: Storage,
    extensionUri: vscode.Uri
  ): void {
    const key = `${session.projectId}/${session.id}`;
    const existing = MemoryViewerPanel.panels.get(key);

    if (existing) {
      existing.panel.reveal();
      existing.update();
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      "claudeAgentHub.memoryViewer",
      `Memory: ${session.name}`,
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
      }
    );

    const viewer = new MemoryViewerPanel(panel, session, storage);
    MemoryViewerPanel.panels.set(key, viewer);
  }

  private update(): void {
    const memories = this.storage.getSessionMemories(
      this.session.projectId,
      this.session.id
    );
    const meta = this.storage.getMemoryMeta(
      this.session.projectId,
      this.session.id
    );
    this.panel.webview.html = this.getHtml(memories, meta);
  }

  private async handleMessage(msg: any): Promise<void> {
    switch (msg.command) {
      case "addMemory": {
        const name = await vscode.window.showInputBox({ prompt: "Memory name" });
        if (!name) return;
        const description = await vscode.window.showInputBox({
          prompt: "Short description",
        });
        if (!description) return;
        const type = (await vscode.window.showQuickPick(
          ["knowledge", "reference", "feedback"],
          { placeHolder: "Memory type" }
        )) as MemoryFile["type"] | undefined;
        if (!type) return;
        const content = await vscode.window.showInputBox({
          prompt: "Memory content (or edit the file after)",
          placeHolder: "Key facts...",
        });
        if (!content) return;

        this.storage.addMemory(
          this.session.projectId,
          this.session.id,
          name,
          description,
          type,
          content
        );
        this.update();
        break;
      }
      case "openFile": {
        const uri = vscode.Uri.file(msg.filePath);
        await vscode.window.showTextDocument(uri);
        break;
      }
      case "archiveMemory": {
        this.storage.archiveMemory(
          this.session.projectId,
          this.session.id,
          msg.filePath
        );
        this.update();
        vscode.window.showInformationMessage(`Archived "${msg.name}".`);
        break;
      }
      case "promoteMemory": {
        this.storage.promoteMemory(
          this.session.projectId,
          this.session.id,
          msg.filePath
        );
        this.update();
        vscode.window.showInformationMessage(`Promoted "${msg.name}" to active.`);
        break;
      }
      case "deleteMemory": {
        const confirm = await vscode.window.showWarningMessage(
          `Permanently delete memory "${msg.name}"?`,
          { modal: true },
          "Delete"
        );
        if (confirm !== "Delete") return;

        this.storage.deleteMemory(
          this.session.projectId,
          this.session.id,
          msg.filePath
        );
        this.update();
        break;
      }
      case "refresh": {
        this.update();
        break;
      }
    }
  }

  private getHtml(memories: MemoryFile[], meta: MemoryMeta): string {
    const active = memories.filter((m) => m.status === "active");
    const archived = memories.filter((m) => m.status === "archived");
    const budgetPercent = Math.min(
      100,
      Math.round((meta.currentTokens / meta.tokenBudget) * 100)
    );
    const budgetColor =
      budgetPercent > 80
        ? "var(--vscode-errorForeground)"
        : budgetPercent > 60
          ? "var(--vscode-charts-orange)"
          : "var(--vscode-charts-green)";

    const renderCard = (m: MemoryFile) => {
      const isArchived = m.status === "archived";
      const actionBtn = isArchived
        ? `<button class="btn-icon btn-promote" onclick="promoteMemory('${this.escapeAttr(m.name)}', '${this.escapeAttr(m.filePath)}')">Activate</button>`
        : `<button class="btn-icon btn-archive" onclick="archiveMemory('${this.escapeAttr(m.name)}', '${this.escapeAttr(m.filePath)}')">Archive</button>`;

      return `
      <div class="memory-card ${isArchived ? "archived" : ""}">
        <div class="memory-header">
          <span class="memory-type type-${m.type}">${m.type}</span>
          ${isArchived ? '<span class="status-badge archived-badge">ARCHIVED</span>' : ""}
          <h3>${this.escapeHtml(m.name)}</h3>
          <div class="memory-actions">
            <button class="btn-icon" onclick="openFile('${this.escapeAttr(m.filePath)}')">Edit</button>
            ${actionBtn}
            <button class="btn-icon btn-danger" onclick="deleteMemory('${this.escapeAttr(m.name)}', '${this.escapeAttr(m.filePath)}')">Delete</button>
          </div>
        </div>
        <p class="memory-desc">${this.escapeHtml(m.description)}</p>
        ${m.created ? `<p class="memory-meta">Created: ${m.created.split("T")[0]}${m.lastUsed ? ` | Last used: ${m.lastUsed.split("T")[0]}` : ""}</p>` : ""}
        <pre class="memory-content">${this.escapeHtml(m.content)}</pre>
      </div>`;
    };

    const activeCards = active.map(renderCard).join("\n");
    const archivedCards = archived.map(renderCard).join("\n");

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Memory Viewer</title>
  <style>
    body {
      font-family: var(--vscode-font-family);
      color: var(--vscode-foreground);
      background: var(--vscode-editor-background);
      padding: 16px;
      margin: 0;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 20px;
      border-bottom: 1px solid var(--vscode-panel-border);
      padding-bottom: 12px;
    }
    .header h1 { margin: 0; font-size: 1.4em; }
    .header .subtitle {
      color: var(--vscode-descriptionForeground);
      font-size: 0.9em;
      margin-top: 4px;
    }
    .toolbar { display: flex; gap: 8px; }
    .btn {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: none;
      padding: 6px 12px;
      cursor: pointer;
      border-radius: 2px;
      font-size: 0.85em;
    }
    .btn:hover { background: var(--vscode-button-hoverBackground); }
    .btn-icon {
      background: transparent;
      color: var(--vscode-textLink-foreground);
      border: none;
      cursor: pointer;
      padding: 2px 6px;
      font-size: 0.8em;
    }
    .btn-icon:hover { text-decoration: underline; }
    .btn-danger { color: var(--vscode-errorForeground); }
    .btn-archive { color: var(--vscode-charts-orange); }
    .btn-promote { color: var(--vscode-charts-green); }

    .budget-bar {
      margin-bottom: 16px;
      padding: 10px 14px;
      background: var(--vscode-editor-inactiveSelectionBackground);
      border-radius: 4px;
    }
    .budget-label {
      display: flex;
      justify-content: space-between;
      font-size: 0.85em;
      margin-bottom: 6px;
    }
    .budget-track {
      height: 6px;
      background: var(--vscode-panel-border);
      border-radius: 3px;
      overflow: hidden;
    }
    .budget-fill {
      height: 100%;
      border-radius: 3px;
      transition: width 0.3s;
    }

    .stats { display: flex; gap: 16px; margin-bottom: 16px; }
    .stat {
      background: var(--vscode-editor-inactiveSelectionBackground);
      padding: 8px 14px;
      border-radius: 4px;
      font-size: 0.85em;
    }
    .stat strong { display: block; font-size: 1.3em; margin-bottom: 2px; }

    .section-title {
      font-size: 1.1em;
      margin: 20px 0 10px;
      padding-bottom: 6px;
      border-bottom: 1px solid var(--vscode-panel-border);
    }

    .memory-card {
      border: 1px solid var(--vscode-panel-border);
      border-radius: 4px;
      padding: 12px 16px;
      margin-bottom: 12px;
    }
    .memory-card.archived { opacity: 0.6; }
    .memory-header {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .memory-header h3 { margin: 0; flex: 1; font-size: 1em; }
    .memory-type {
      font-size: 0.7em;
      padding: 2px 6px;
      border-radius: 3px;
      text-transform: uppercase;
      font-weight: bold;
    }
    .type-knowledge { background: var(--vscode-charts-blue); color: white; }
    .type-reference { background: var(--vscode-charts-green); color: white; }
    .type-feedback { background: var(--vscode-charts-orange); color: white; }
    .status-badge {
      font-size: 0.65em;
      padding: 1px 5px;
      border-radius: 3px;
      text-transform: uppercase;
      font-weight: bold;
    }
    .archived-badge {
      background: var(--vscode-descriptionForeground);
      color: var(--vscode-editor-background);
    }
    .memory-desc {
      color: var(--vscode-descriptionForeground);
      margin: 6px 0;
      font-size: 0.85em;
    }
    .memory-meta {
      color: var(--vscode-descriptionForeground);
      font-size: 0.75em;
      margin: 4px 0;
    }
    .memory-content {
      background: var(--vscode-textCodeBlock-background);
      padding: 10px;
      border-radius: 3px;
      font-size: 0.8em;
      white-space: pre-wrap;
      word-wrap: break-word;
      max-height: 200px;
      overflow-y: auto;
      margin: 8px 0 0;
    }
    .empty-state {
      text-align: center;
      color: var(--vscode-descriptionForeground);
      padding: 40px;
    }
    .empty-state h2 { margin-bottom: 8px; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>${this.escapeHtml(this.session.name)}</h1>
      <div class="subtitle">${this.escapeHtml(this.session.role)}</div>
    </div>
    <div class="toolbar">
      <button class="btn" onclick="refresh()">Refresh</button>
      <button class="btn" onclick="addMemory()">+ Add Memory</button>
    </div>
  </div>

  <div class="budget-bar">
    <div class="budget-label">
      <span>Token Budget</span>
      <span style="color: ${budgetColor}">${meta.currentTokens.toLocaleString()} / ${meta.tokenBudget.toLocaleString()} tokens (${budgetPercent}%)</span>
    </div>
    <div class="budget-track">
      <div class="budget-fill" style="width: ${budgetPercent}%; background: ${budgetColor}"></div>
    </div>
  </div>

  <div class="stats">
    <div class="stat"><strong>${active.length}</strong>active</div>
    <div class="stat"><strong>${archived.length}</strong>archived</div>
    <div class="stat"><strong>${memories.filter((m) => m.type === "knowledge").length}</strong>knowledge</div>
    <div class="stat"><strong>${memories.filter((m) => m.type === "reference").length}</strong>references</div>
  </div>

  ${active.length === 0 && archived.length === 0 ? '<div class="empty-state"><h2>No memories yet</h2><p>Start the session and let the agent work, or add memories manually.</p></div>' : ""}

  ${active.length > 0 ? `<h2 class="section-title">Active Memories</h2>\n${activeCards}` : ""}

  ${archived.length > 0 ? `<h2 class="section-title">Archived</h2>\n${archivedCards}` : ""}

  <script>
    const vscode = acquireVsCodeApi();

    function addMemory() {
      vscode.postMessage({ command: 'addMemory' });
    }

    function openFile(filePath) {
      vscode.postMessage({ command: 'openFile', filePath });
    }

    function archiveMemory(name, filePath) {
      vscode.postMessage({ command: 'archiveMemory', name, filePath });
    }

    function promoteMemory(name, filePath) {
      vscode.postMessage({ command: 'promoteMemory', name, filePath });
    }

    function deleteMemory(name, filePath) {
      vscode.postMessage({ command: 'deleteMemory', name, filePath });
    }

    function refresh() {
      vscode.postMessage({ command: 'refresh' });
    }
  </script>
</body>
</html>`;
  }

  private escapeHtml(text: string): string {
    return text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  private escapeAttr(text: string): string {
    return text.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  }

  private dispose(): void {
    const key = `${this.session.projectId}/${this.session.id}`;
    MemoryViewerPanel.panels.delete(key);
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
