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
  status: "active" | "archived";
  content: string;
  filePath: string;
  created?: string;
  lastUsed?: string;
}

export interface MemoryMeta {
  tokenBudget: number;
  currentTokens: number;
  activeCount: number;
  archivedCount: number;
}

export interface ProjectIndex {
  projects: { id: string; name: string; path: string }[];
}
