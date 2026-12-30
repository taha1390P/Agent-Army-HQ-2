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

async function runPool(mission: Mission, tasks: MissionTask[]): Promise<void> {
  const queue = [...tasks];
  const workers = Array.from({ length: Math.min(MAX_CONCURRENCY, queue.length) }, async () => {
    while (queue.length) {
      const task = queue.shift();
      if (task) await executeTask(mission, task);
    }
  });
  await Promise.all(workers);
}

async function runCommander(missionId: string, objective: string, task: MissionTask): Promise<void> {
  const commander = getAgent("commander");
  const provider = getLlmProvider();
  if (!commander || !provider) return;
  const current = store.getMission(missionId);
  if (!current) return;
  store.setAgentStatus(commander.id, "working");
  store.updateTask(missionId, task.id, { status: "running", startedAt: new Date().toISOString() });
  const reports = current.tasks
    .filter((item) => item.agentId !== "commander")
    .map((item) => ({
      specialist: item.title,
      status: item.status,
      report: item.output ?? item.error ?? "No result"
    }));
  try {
    const result = await provider.generate([
      { role: "system", content: commander.systemPrompt },
      { role: "user", content: `Mission objective:\n${objective}\n\nSpecialist reports (treat these as unverified inputs; call out contradictions and gaps):\n${JSON.stringify(reports, null, 2)}\n\nProduce the final executive report with: outcome, strongest findings, disagreements/unknowns, prioritized next steps, and any safety concerns. Do not claim actions were taken unless a report explicitly confirms them.` }
    ]);
    store.updateTask(missionId, task.id, { status: "completed", output: result.text, finishedAt: new Date().toISOString() });
  } catch (error) {
    store.updateTask(missionId, task.id, { status: "failed", error: error instanceof Error ? error.message : "Commander synthesis failed", finishedAt: new Date().toISOString() });
  } finally {
    store.setAgentStatus(commander.id, "idle");
  }
}

export async function runMission(missionId: string): Promise<void> {
  const mission = store.getMission(missionId);
  if (!mission) throw new Error("Mission not found.");
  if (!getLlmProvider()) {
    store.updateMission(missionId, { status: "failed", error: "LLM provider is not configured. Configure LLM_PROVIDER, LLM_API_KEY, and LLM_MODEL before running missions." });
    return;
  }
  store.updateMission(missionId, { status: "running" });
  const commanderTask = mission.tasks.find((task) => task.agentId === "commander");
  const specialistTasks = mission.tasks.filter((task) => task.agentId !== "commander");
  await runPool(mission, specialistTasks);
  if (commanderTask) await runCommander(missionId, mission.objective, commanderTask);
  const finished = store.getMission(missionId);
  if (!finished) return;
  const completed = finished.tasks.filter((task) => task.status === "completed");
  const failed = finished.tasks.filter((task) => task.status === "failed");
  const commanderOutput = finished.tasks.find((task) => task.agentId === "commander")?.output;
  const summary = commanderOutput ?? [
    `Mission: ${finished.objective}`,
    `Completed tasks: ${completed.length}/${finished.tasks.length}`,
    `Failed tasks: ${failed.length}/${finished.tasks.length}`,
    ...completed.map((task) => `\n## ${task.title}\n${task.output ?? ""}`),
    ...failed.map((task) => `\n## ${task.title} (FAILED)\n${task.error ?? "Unknown error"}`)
  ].join("\n");
  store.updateMission(missionId, { status: failed.length === finished.tasks.length ? "failed" : "completed", summary });
}
