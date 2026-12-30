import { randomUUID } from "node:crypto";
import { getAgent } from "../agents/registry.js";
import type { Mission, MissionTask } from "../domain/types.js";
import { getLlmProvider } from "../providers/llm.js";
import { store } from "../storage/memory-store.js";

const MAX_CONCURRENCY = 4;

async function executeTask(mission: Mission, task: MissionTask): Promise<void> {
  const agent = getAgent(task.agentId);
  const provider = getLlmProvider();
  if (!agent || !provider) throw new Error("Agent or LLM provider unavailable.");
  store.setAgentStatus(agent.id, "working");
  store.updateTask(mission.id, task.id, { status: "running", startedAt: new Date().toISOString() });
  try {
    const result = await provider.generate([
      { role: "system", content: agent.systemPrompt },
      { role: "user", content: `Mission objective:\n${mission.objective}\n\nYour assignment: ${agent.description}\nReturn a concise, useful specialist report. State assumptions and limitations.` }
    ]);
    store.updateTask(mission.id, task.id, { status: "completed", output: result.text, finishedAt: new Date().toISOString() });
  } catch (error) {
    store.updateTask(mission.id, task.id, { status: "failed", error: error instanceof Error ? error.message : "Unknown task failure", finishedAt: new Date().toISOString() });
  } finally {
    store.setAgentStatus(agent.id, "idle");
  }
}

async function runPool(mission: Mission): Promise<void> {
  const queue = [...mission.tasks];
  const workers = Array.from({ length: Math.min(MAX_CONCURRENCY, queue.length) }, async () => {
    while (queue.length) {
      const task = queue.shift();
      if (task) await executeTask(mission, task);
    }
  });
  await Promise.all(workers);
}

export async function runMission(missionId: string): Promise<void> {
  const mission = store.getMission(missionId);
  if (!mission) throw new Error("Mission not found.");
  if (!getLlmProvider()) {
    store.updateMission(missionId, { status: "failed", error: "LLM provider is not configured. Configure LLM_PROVIDER, LLM_API_KEY, and LLM_MODEL before running missions." });
    return;
  }
  store.updateMission(missionId, { status: "running", error: undefined });
  await runPool(mission);
  const finished = store.getMission(missionId);
  if (!finished) return;
  const completed = finished.tasks.filter((task) => task.status === "completed");
  const failed = finished.tasks.filter((task) => task.status === "failed");
  const summary = [
    `Mission: ${finished.objective}`,
    `Completed tasks: ${completed.length}/${finished.tasks.length}`,
    `Failed tasks: ${failed.length}/${finished.tasks.length}`,
    ...completed.map((task) => `\n## ${task.title}\n${task.output ?? ""}`),
    ...failed.map((task) => `\n## ${task.title} (FAILED)\n${task.error ?? "Unknown error"}`)
  ].join("\n");
  store.updateMission(missionId, { status: failed.length === finished.tasks.length ? "failed" : "completed", summary });
}

export function newMissionId(): string { return randomUUID(); }
