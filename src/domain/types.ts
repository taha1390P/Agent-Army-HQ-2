export type AgentStatus = "idle" | "working" | "disabled";
export type MissionStatus = "queued" | "running" | "completed" | "failed";
export type TaskStatus = "queued" | "running" | "completed" | "failed";

export interface AgentDefinition {
  id: string;
  name: string;
  title: string;
  description: string;
  capabilities: string[];
  systemPrompt: string;
}

export interface AgentRecord extends AgentDefinition {
  status: AgentStatus;
}

export interface MissionTask {
  id: string;
  agentId: string;
  title: string;
  status: TaskStatus;
  output?: string;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface Mission {
  id: string;
  objective: string;
  status: MissionStatus;
  createdAt: string;
  updatedAt: string;
  tasks: MissionTask[];
  summary?: string;
  error?: string;
  executionMode: "live" | "mock" | "not_configured";
}

export interface CreateMissionInput {
  objective: string;
  agentIds?: string[];
}
