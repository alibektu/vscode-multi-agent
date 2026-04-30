export interface Project {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  sessions: string[];
}

export interface Session {
  id: string;
  projectId: string;
  name: string;
  role: string;
  status: "idle" | "active" | "archived";
  createdAt: string;
  lastActiveAt?: string;
  worktree?: WorktreeInfo;
  dependsOn?: string[];
}

export interface WorktreeInfo {
  path: string;
  branch: string;
}

export interface MemoryFile {
  name: string;
  description: string;
  type: "knowledge" | "reference" | "feedback";
  content: string;
  filePath: string;
}

export interface ProjectIndex {
  projects: { id: string; name: string; path: string }[];
}
