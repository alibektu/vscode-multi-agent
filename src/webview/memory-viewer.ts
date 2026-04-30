import * as vscode from "vscode";
import { Session, MemoryFile } from "../types";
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
    this.panel.webview.html = this.getHtml(memories);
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
      case "deleteMemory": {
        const confirm = await vscode.window.showWarningMessage(
          `Delete memory "${msg.name}"?`,
          { modal: true },
          "Delete"
        );
        if (confirm !== "Delete") return;

        const fs = await import("fs");
        if (fs.existsSync(msg.filePath)) {
          fs.unlinkSync(msg.filePath);
        }
        this.update();
        break;
      }
      case "refresh": {
        this.update();
        break;
      }
    }
  }

  private getHtml(memories: MemoryFile[]): string {
    const memoryCards = memories
      .map(
        (m) => `
      <div class="memory-card">
        <div class="memory-header">
          <span class="memory-type type-${m.type}">${m.type}</span>
          <h3>${this.escapeHtml(m.name)}</h3>
          <div class="memory-actions">
            <button class="btn-icon" onclick="openFile('${this.escapeAttr(m.filePath)}')">Edit</button>
            <button class="btn-icon btn-danger" onclick="deleteMemory('${this.escapeAttr(m.name)}', '${this.escapeAttr(m.filePath)}')">Delete</button>
          </div>
        </div>
        <p class="memory-desc">${this.escapeHtml(m.description)}</p>
        <pre class="memory-content">${this.escapeHtml(m.content)}</pre>
      </div>`
      )
      .join("\n");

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
    .header h1 {
      margin: 0;
      font-size: 1.4em;
    }
    .header .subtitle {
      color: var(--vscode-descriptionForeground);
      font-size: 0.9em;
      margin-top: 4px;
    }
    .toolbar {
      display: flex;
      gap: 8px;
    }
    .btn {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: none;
      padding: 6px 12px;
      cursor: pointer;
      border-radius: 2px;
      font-size: 0.85em;
    }
    .btn:hover {
      background: var(--vscode-button-hoverBackground);
    }
    .btn-icon {
      background: transparent;
      color: var(--vscode-textLink-foreground);
      border: none;
      cursor: pointer;
      padding: 2px 6px;
      font-size: 0.8em;
    }
    .btn-icon:hover {
      text-decoration: underline;
    }
    .btn-danger {
      color: var(--vscode-errorForeground);
    }
    .stats {
      display: flex;
      gap: 16px;
      margin-bottom: 16px;
    }
    .stat {
      background: var(--vscode-editor-inactiveSelectionBackground);
      padding: 8px 14px;
      border-radius: 4px;
      font-size: 0.85em;
    }
    .stat strong {
      display: block;
      font-size: 1.3em;
      margin-bottom: 2px;
    }
    .memory-card {
      border: 1px solid var(--vscode-panel-border);
      border-radius: 4px;
      padding: 12px 16px;
      margin-bottom: 12px;
    }
    .memory-header {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .memory-header h3 {
      margin: 0;
      flex: 1;
      font-size: 1em;
    }
    .memory-type {
      font-size: 0.7em;
      padding: 2px 6px;
      border-radius: 3px;
      text-transform: uppercase;
      font-weight: bold;
    }
    .type-knowledge {
      background: var(--vscode-charts-blue);
      color: white;
    }
    .type-reference {
      background: var(--vscode-charts-green);
      color: white;
    }
    .type-feedback {
      background: var(--vscode-charts-orange);
      color: white;
    }
    .memory-desc {
      color: var(--vscode-descriptionForeground);
      margin: 6px 0;
      font-size: 0.85em;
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
    .empty-state h2 {
      margin-bottom: 8px;
    }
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

  <div class="stats">
    <div class="stat"><strong>${memories.length}</strong>memories</div>
    <div class="stat"><strong>${memories.filter((m) => m.type === "knowledge").length}</strong>knowledge</div>
    <div class="stat"><strong>${memories.filter((m) => m.type === "reference").length}</strong>references</div>
    <div class="stat"><strong>${memories.filter((m) => m.type === "feedback").length}</strong>feedback</div>
  </div>

  ${memories.length === 0 ? '<div class="empty-state"><h2>No memories yet</h2><p>This session hasn\'t accumulated any knowledge. Start the session and let the agent work, or add memories manually.</p></div>' : memoryCards}

  <script>
    const vscode = acquireVsCodeApi();

    function addMemory() {
      vscode.postMessage({ command: 'addMemory' });
    }

    function openFile(filePath) {
      vscode.postMessage({ command: 'openFile', filePath });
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
