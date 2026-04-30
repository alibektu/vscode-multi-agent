import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { Project, Session, MemoryFile, ProjectIndex } from "../types";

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

    const fileContent = `---\nname: ${name}\ndescription: ${description}\ntype: ${type}\n---\n\n${content}\n`;
    fs.writeFileSync(filePath, fileContent);

    const indexPath = path.join(memoryDir, "MEMORY.md");
    const indexContent = fs.readFileSync(indexPath, "utf-8");
    const entry = `- [${name}](${fileName}) — ${description}\n`;
    if (!indexContent.includes(fileName)) {
      fs.writeFileSync(indexPath, indexContent + entry);
    }
  }

  getMemoryAsClaudeMd(projectId: string, sessionId: string): string {
    const memories = this.getSessionMemories(projectId, sessionId);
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

    const ownMemories = this.getSessionMemories(projectId, sessionId);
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

      const memories = this.getSessionMemories(projectId, depId);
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

  getMemoryDirPath(projectId: string, sessionId: string): string {
    return this.getMemoryDir(projectId, sessionId);
  }

  private parseMemoryFile(raw: string): Omit<MemoryFile, "filePath"> {
    const frontmatterMatch = raw.match(/^---\n([\s\S]*?)\n---\n\n?([\s\S]*)$/);
    if (!frontmatterMatch) {
      return { name: "Unknown", description: "", type: "knowledge", content: raw };
    }

    const frontmatter = frontmatterMatch[1];
    const content = frontmatterMatch[2].trim();

    const getName = (s: string) => s.match(/^name:\s*(.+)$/m)?.[1] ?? "Unknown";
    const getDesc = (s: string) => s.match(/^description:\s*(.+)$/m)?.[1] ?? "";
    const getType = (s: string) =>
      (s.match(/^type:\s*(.+)$/m)?.[1] as MemoryFile["type"]) ?? "knowledge";

    return {
      name: getName(frontmatter),
      description: getDesc(frontmatter),
      type: getType(frontmatter),
      content,
    };
  }

  private slugify(text: string): string {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
  }
}
