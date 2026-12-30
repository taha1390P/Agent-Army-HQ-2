import { randomUUID } from "node:crypto";
import type { AgentRecord, Mission, MissionEvent, MissionTask } from "../domain/types.js";
import { AGENTS } from "../agents/registry.js";

class MemoryStore {
  private readonly agents = new Map<string, AgentRecord>(AGENTS.map((agent) => [agent.id, { ...agent, status: "idle" }]));
  private readonly missions = new Map<string, Mission>();
  private readonly events = new Map<string, MissionEvent[]>();

  async initialize(): Promise<void> {}
  async listAgents(): Promise<AgentRecord[]> { return [...this.agents.values()]; }
  async getAgent(id: string): Promise<AgentRecord | undefined> { return this.agents.get(id); }
  async setAgentStatus(id: string, status: AgentRecord["status"]): Promise<void> {
    const agent = this.agents.get(id);
    if (agent) this.agents.set(id, { ...agent, status });
  }
  async createMission(objective: string, agentIds: string[], executionMode: Mission["executionMode"]): Promise<Mission> {
    const now = new Date().toISOString();
    const tasks: MissionTask[] = agentIds.map((agentId) => ({
      id: randomUUID(), agentId, title: this.agents.get(agentId)?.title ?? agentId, status: "queued"
    }));
    const mission: Mission = { id: randomUUID(), objective, status: "queued", createdAt: now, updatedAt: now, tasks, executionMode };
    this.missions.set(mission.id, mission);
    await this.addEvent(mission.id, { type: "mission.created", message: "Mission created and queued." });
    return mission;
  }
  async getMission(id: string): Promise<Mission | undefined> { return this.missions.get(id); }
  async addEvent(missionId: string, event: Omit<MissionEvent, "id" | "missionId" | "createdAt">): Promise<void> {
    const entry: MissionEvent = { ...event, id: randomUUID(), missionId, createdAt: new Date().toISOString() };
    this.events.set(missionId, [...(this.events.get(missionId) ?? []), entry]);
  }
  async listEvents(missionId: string): Promise<MissionEvent[]> { return this.events.get(missionId) ?? []; }
  async listMissions(): Promise<Mission[]> { return [...this.missions.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  async updateMission(id: string, patch: Partial<Mission>): Promise<Mission> {
    const current = this.missions.get(id);
    if (!current) throw new Error("Mission not found.");
    const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
    this.missions.set(id, next);
    return next;
  }
  async updateTask(missionId: string, taskId: string, patch: Partial<MissionTask>): Promise<Mission> {
    const mission = await this.getMission(missionId);
    if (!mission) throw new Error("Mission not found.");
    const tasks = mission.tasks.map((task) => task.id === taskId ? { ...task, ...patch } : task);
    return this.updateMission(missionId, { tasks });
  }
}

import { env } from "../config/env.js";
import { PostgresStore } from "./postgres-store.js";

export const store = env.DATABASE_URL ? new PostgresStore(env.DATABASE_URL) : new MemoryStore();
