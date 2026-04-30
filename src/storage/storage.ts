import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { Project, Session, MemoryFile, MemoryMeta, ProjectIndex } from "../types";

const DEFAULT_TOKEN_BUDGET = 25000;

export class Storage {
  private baseDir: string;

  constructor() {
    this.baseDir = path.join(os.homedir(), ".claude-agent-hub");
    this.ensureBaseDir();
  }

  private ensureBaseDir(): void {
    fs.mkdirSync(this.baseDir, { recursive: true });
    const indexPath = this.getProjectIndexPath();
    if (!fs.existsSync(indexPath)) {
      fs.writeFileSync(indexPath, JSON.stringify({ projects: [] }, null, 2));
    }
  }

  private getProjectIndexPath(): string {
    return path.join(this.baseDir, "projects.json");
  }

  private getProjectDir(projectId: string): string {
    return path.join(this.baseDir, "projects", projectId);
  }

  private getSessionDir(projectId: string, sessionId: string): string {
    return path.join(this.getProjectDir(projectId), "sessions", sessionId);
  }

  private getMemoryDir(projectId: string, sessionId: string): string {
    return path.join(this.getSessionDir(projectId, sessionId), "memory");
  }

  getProjectIndex(): ProjectIndex {
    const raw = fs.readFileSync(this.getProjectIndexPath(), "utf-8");
    return JSON.parse(raw);
  }

  private saveProjectIndex(index: ProjectIndex): void {
    fs.writeFileSync(this.getProjectIndexPath(), JSON.stringify(index, null, 2));
  }

  // --- Projects ---

  createProject(name: string, description?: string): Project {
    const id = this.slugify(name);
    const projectDir = this.getProjectDir(id);
    fs.mkdirSync(path.join(projectDir, "sessions"), { recursive: true });

    const project: Project = {
      id,
      name,
      description,
      createdAt: new Date().toISOString(),
      sessions: [],
    };
    fs.writeFileSync(
      path.join(projectDir, "project.json"),
      JSON.stringify(project, null, 2)
    );

    const index = this.getProjectIndex();
    index.projects.push({ id, name, path: projectDir });
    this.saveProjectIndex(index);

    return project;
  }

  getProject(projectId: string): Project | undefined {
    const projectFile = path.join(this.getProjectDir(projectId), "project.json");
    if (!fs.existsSync(projectFile)) return undefined;
    return JSON.parse(fs.readFileSync(projectFile, "utf-8"));
  }

  listProjects(): Project[] {
    const index = this.getProjectIndex();
    return index.projects
      .map((p) => this.getProject(p.id))
      .filter((p): p is Project => p !== undefined);
  }

  deleteProject(projectId: string): void {
    const projectDir = this.getProjectDir(projectId);
    if (fs.existsSync(projectDir)) {
      fs.rmSync(projectDir, { recursive: true });
    }
    const index = this.getProjectIndex();
    index.projects = index.projects.filter((p) => p.id !== projectId);
    this.saveProjectIndex(index);
  }

  // --- Sessions ---

  createSession(projectId: string, name: string, role: string): Session {
    const id = this.slugify(name);
    const sessionDir = this.getSessionDir(projectId, id);
    const memoryDir = this.getMemoryDir(projectId, id);
    fs.mkdirSync(memoryDir, { recursive: true });

    const session: Session = {
      id,
      projectId,
      name,
      role,
      status: "idle",
      createdAt: new Date().toISOString(),
    };
    fs.writeFileSync(
      path.join(sessionDir, "session.json"),
      JSON.stringify(session, null, 2)
    );

    fs.writeFileSync(path.join(memoryDir, "MEMORY.md"), "# Memory\n");

    const meta: MemoryMeta = {
      tokenBudget: DEFAULT_TOKEN_BUDGET,
      currentTokens: 0,
      activeCount: 0,
      archivedCount: 0,
    };
    fs.writeFileSync(
      path.join(memoryDir, "memory-meta.json"),
      JSON.stringify(meta, null, 2)
    );

    const project = this.getProject(projectId);
    if (project) {
      project.sessions.push(id);
      fs.writeFileSync(
        path.join(this.getProjectDir(projectId), "project.json"),
        JSON.stringify(project, null, 2)
      );
    }

    return session;
  }

  getSession(projectId: string, sessionId: string): Session | undefined {
    const sessionFile = path.join(
      this.getSessionDir(projectId, sessionId),
      "session.json"
    );
    if (!fs.existsSync(sessionFile)) return undefined;
    return JSON.parse(fs.readFileSync(sessionFile, "utf-8"));
  }

  listSessions(projectId: string): Session[] {
    const project = this.getProject(projectId);
    if (!project) return [];
    return project.sessions
      .map((sid) => this.getSession(projectId, sid))
      .filter((s): s is Session => s !== undefined);
  }

  updateSession(session: Session): void {
    const sessionDir = this.getSessionDir(session.projectId, session.id);
    fs.writeFileSync(
      path.join(sessionDir, "session.json"),
      JSON.stringify(session, null, 2)
    );
  }

  deleteSession(projectId: string, sessionId: string): void {
    const sessionDir = this.getSessionDir(projectId, sessionId);
    if (fs.existsSync(sessionDir)) {
      fs.rmSync(sessionDir, { recursive: true });
    }
    const project = this.getProject(projectId);
    if (project) {
      project.sessions = project.sessions.filter((s) => s !== sessionId);
      fs.writeFileSync(
        path.join(this.getProjectDir(projectId), "project.json"),
        JSON.stringify(project, null, 2)
      );
    }
  }

  // --- Memory ---

  getSessionMemories(projectId: string, sessionId: string): MemoryFile[] {
    const memoryDir = this.getMemoryDir(projectId, sessionId);
    if (!fs.existsSync(memoryDir)) return [];

    const files = fs.readdirSync(memoryDir).filter(
      (f) => f.endsWith(".md") && f !== "MEMORY.md"
    );

    return files.map((f) => {
      const filePath = path.join(memoryDir, f);
      const raw = fs.readFileSync(filePath, "utf-8");
      const parsed = this.parseMemoryFile(raw);
      return { ...parsed, filePath };
    });
  }

  getActiveMemories(projectId: string, sessionId: string): MemoryFile[] {
    return this.getSessionMemories(projectId, sessionId).filter(
      (m) => m.status === "active"
    );
  }

  getArchivedMemories(projectId: string, sessionId: string): MemoryFile[] {
    return this.getSessionMemories(projectId, sessionId).filter(
      (m) => m.status === "archived"
    );
  }

  addMemory(
    projectId: string,
    sessionId: string,
    name: string,
    description: string,
    type: MemoryFile["type"],
    content: string
  ): void {
    const memoryDir = this.getMemoryDir(projectId, sessionId);
    const fileName = this.slugify(name) + ".md";
    const filePath = path.join(memoryDir, fileName);
    const now = new Date().toISOString();

    const fileContent = [
      "---",
      `name: ${name}`,
      `description: ${description}`,
      `type: ${type}`,
      `status: active`,
      `created: ${now}`,
      `lastUsed: ${now}`,
      "---",
      "",
      content,
      "",
    ].join("\n");
    fs.writeFileSync(filePath, fileContent);

    const indexPath = path.join(memoryDir, "MEMORY.md");
    const indexContent = fs.readFileSync(indexPath, "utf-8");
    const entry = `- [${name}](${fileName}) — ${description}\n`;
    if (!indexContent.includes(fileName)) {
      fs.writeFileSync(indexPath, indexContent + entry);
    }

    this.recalculateMeta(projectId, sessionId);
  }

  archiveMemory(projectId: string, sessionId: string, filePath: string): void {
    this.setMemoryStatus(filePath, "archived");
    this.removeFromIndex(projectId, sessionId, filePath);
    this.recalculateMeta(projectId, sessionId);
  }

  promoteMemory(projectId: string, sessionId: string, filePath: string): void {
    this.setMemoryStatus(filePath, "active");
    this.addToIndex(projectId, sessionId, filePath);
    this.recalculateMeta(projectId, sessionId);
  }

  deleteMemory(projectId: string, sessionId: string, filePath: string): void {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    this.removeFromIndex(projectId, sessionId, filePath);
    this.recalculateMeta(projectId, sessionId);
  }

  getMemoryMeta(projectId: string, sessionId: string): MemoryMeta {
    const metaPath = path.join(
      this.getMemoryDir(projectId, sessionId),
      "memory-meta.json"
    );
    if (!fs.existsSync(metaPath)) {
      return {
        tokenBudget: DEFAULT_TOKEN_BUDGET,
        currentTokens: 0,
        activeCount: 0,
        archivedCount: 0,
      };
    }
    return JSON.parse(fs.readFileSync(metaPath, "utf-8"));
  }

  recalculateMeta(projectId: string, sessionId: string): MemoryMeta {
    const all = this.getSessionMemories(projectId, sessionId);
    const active = all.filter((m) => m.status === "active");
    const archived = all.filter((m) => m.status === "archived");

    const currentTokens = active.reduce(
      (sum, m) => sum + this.estimateTokens(m.content),
      0
    );

    const meta: MemoryMeta = {
      tokenBudget: DEFAULT_TOKEN_BUDGET,
      currentTokens,
      activeCount: active.length,
      archivedCount: archived.length,
    };

    const metaPath = path.join(
      this.getMemoryDir(projectId, sessionId),
      "memory-meta.json"
    );
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
    return meta;
  }

  // --- Memory with Dependencies ---

  getMemoryAsClaudeMd(projectId: string, sessionId: string): string {
    const memories = this.getActiveMemories(projectId, sessionId);
    if (memories.length === 0) return "";

    let content = "# Session Memory\n\n";
    content += "The following knowledge was accumulated in prior context windows. Use it to inform your work.\n\n";

    for (const mem of memories) {
      content += `## ${mem.name}\n\n${mem.content}\n\n`;
    }

    return content;
  }

  getMemoryWithDependencies(projectId: string, sessionId: string): string {
    const MAX_DEPTH = 3;
    const visited = new Set<string>();
    const sections: string[] = [];

    const ownMemories = this.getActiveMemories(projectId, sessionId);
    if (ownMemories.length > 0) {
      let own = "# Your Session Memory\n\n";
      for (const mem of ownMemories) {
        own += `## ${mem.name}\n\n${mem.content}\n\n`;
      }
      sections.push(own);
    }

    visited.add(sessionId);
    const session = this.getSession(projectId, sessionId);
    if (session?.dependsOn) {
      this.resolveInheritedMemories(
        projectId,
        session.dependsOn,
        visited,
        sections,
        1,
        MAX_DEPTH
      );
    }

    if (sections.length === 0) return "";
    return sections.join("\n---\n\n");
  }

  private resolveInheritedMemories(
    projectId: string,
    deps: string[],
    visited: Set<string>,
    sections: string[],
    currentDepth: number,
    maxDepth: number
  ): void {
    if (currentDepth > maxDepth) return;

    for (const depId of deps) {
      if (visited.has(depId)) continue;
      visited.add(depId);

      const depSession = this.getSession(projectId, depId);
      if (!depSession) continue;

      const memories = this.getActiveMemories(projectId, depId);
      if (memories.length > 0) {
        let section = `# Inherited from: ${depSession.name}\n\n`;
        for (const mem of memories) {
          section += `## ${mem.name}\n\n${mem.content}\n\n`;
        }
        sections.push(section);
      }

      if (depSession.dependsOn) {
        this.resolveInheritedMemories(
          projectId,
          depSession.dependsOn,
          visited,
          sections,
          currentDepth + 1,
          maxDepth
        );
      }
    }
  }

  // --- System Prompt with Memory Instructions ---

  buildSystemPrompt(projectId: string, sessionId: string): string {
    const session = this.getSession(projectId, sessionId);
    if (!session) return "";

    const memoryDir = this.getMemoryDir(projectId, sessionId);
    const meta = this.getMemoryMeta(projectId, sessionId);
    const memoryContent = this.getMemoryWithDependencies(projectId, sessionId);

    const parts: string[] = [];

    if (memoryContent) {
      parts.push(memoryContent);
    }

    parts.push(this.getMemoryInstructions(memoryDir, meta));

    return parts.join("\n---\n\n");
  }

  private getMemoryInstructions(memoryDir: string, meta: MemoryMeta): string {
    return `# Memory System

You have a persistent memory system. Knowledge you save here survives context clears.

**Memory directory:** ${memoryDir}
**Token budget:** ${meta.tokenBudget} tokens (current usage: ${meta.currentTokens} tokens, ${meta.activeCount} active memories)

## Writing Memory

When you learn something worth retaining across context clears, create a file at:
  ${memoryDir}/<slug>.md

Use this exact format:
\`\`\`markdown
---
name: <title>
description: <one-line summary>
type: knowledge
status: active
created: <ISO date>
lastUsed: <ISO date>
---

<content — concise, factual, one concept per file, under 2KB>
\`\`\`

Types: knowledge (facts/patterns), reference (pointers to resources), feedback (lessons learned)

After creating a memory file, append a line to ${memoryDir}/MEMORY.md:
  - [<title>](<slug>.md) — <one-line summary>

## Rules

- One concept per file. Keep each file under 2KB.
- Prefer UPDATING an existing memory over creating a new one if the topic overlaps.
- Slug format: lowercase, hyphens, no spaces (e.g. "kafka-consumer-groups.md")

## When to Write Memory

- You discovered how something works (architecture, API behavior, gotchas)
- You made a decision that future-you needs to know about
- You found a pattern that applies beyond the current task
- You learned something from errors or debugging

## When NOT to Write Memory

- Temporary debugging info
- Task-specific steps that won't matter after completion
- Information already in the codebase (code comments, README, docs)
- Trivial facts that any developer would know`;
  }

  // --- Utilities ---

  getMemoryDirPath(projectId: string, sessionId: string): string {
    return this.getMemoryDir(projectId, sessionId);
  }

  private setMemoryStatus(filePath: string, status: "active" | "archived"): void {
    if (!fs.existsSync(filePath)) return;
    let raw = fs.readFileSync(filePath, "utf-8");

    if (raw.match(/^status:\s*.+$/m)) {
      raw = raw.replace(/^status:\s*.+$/m, `status: ${status}`);
    } else {
      raw = raw.replace(/^(type:\s*.+)$/m, `$1\nstatus: ${status}`);
    }

    const now = new Date().toISOString();
    if (status === "active") {
      if (raw.match(/^lastUsed:\s*.+$/m)) {
        raw = raw.replace(/^lastUsed:\s*.+$/m, `lastUsed: ${now}`);
      } else {
        raw = raw.replace(/^(status:\s*.+)$/m, `$1\nlastUsed: ${now}`);
      }
    }

    fs.writeFileSync(filePath, raw);
  }

  private removeFromIndex(projectId: string, sessionId: string, filePath: string): void {
    const memoryDir = this.getMemoryDir(projectId, sessionId);
    const indexPath = path.join(memoryDir, "MEMORY.md");
    if (!fs.existsSync(indexPath)) return;

    const fileName = path.basename(filePath);
    const lines = fs.readFileSync(indexPath, "utf-8").split("\n");
    const filtered = lines.filter((l) => !l.includes(fileName));
    fs.writeFileSync(indexPath, filtered.join("\n"));
  }

  private addToIndex(projectId: string, sessionId: string, filePath: string): void {
    const memoryDir = this.getMemoryDir(projectId, sessionId);
    const indexPath = path.join(memoryDir, "MEMORY.md");
    const fileName = path.basename(filePath);

    const indexContent = fs.readFileSync(indexPath, "utf-8");
    if (indexContent.includes(fileName)) return;

    const raw = fs.readFileSync(filePath, "utf-8");
    const parsed = this.parseMemoryFile(raw);
    const entry = `- [${parsed.name}](${fileName}) — ${parsed.description}\n`;
    fs.writeFileSync(indexPath, indexContent + entry);
  }

  private parseMemoryFile(raw: string): Omit<MemoryFile, "filePath"> {
    const frontmatterMatch = raw.match(/^---\n([\s\S]*?)\n---\n\n?([\s\S]*)$/);
    if (!frontmatterMatch) {
      return {
        name: "Unknown",
        description: "",
        type: "knowledge",
        status: "active",
        content: raw,
      };
    }

    const frontmatter = frontmatterMatch[1];
    const content = frontmatterMatch[2].trim();

    const get = (key: string, fallback: string) =>
      frontmatter.match(new RegExp(`^${key}:\\s*(.+)$`, "m"))?.[1] ?? fallback;

    return {
      name: get("name", "Unknown"),
      description: get("description", ""),
      type: get("type", "knowledge") as MemoryFile["type"],
      status: get("status", "active") as MemoryFile["status"],
      content,
      created: get("created", ""),
      lastUsed: get("lastUsed", ""),
    };
  }

  private estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  private slugify(text: string): string {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
  }
}
