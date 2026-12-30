import type { MissionTask } from "../domain/types.js";

const prerequisites: Record<string, string[]> = {
  developer: ["architect"],
  security: ["architect", "developer"],
  reviewer: ["developer"],
  tester: ["developer"],
  "qa-monitor": ["reviewer", "tester"],
  writer: ["researcher", "web-researcher"],
  "data-analyst": ["researcher", "web-researcher"],
  "media-director": ["image-creator"],
  "automation-operator": ["architect", "developer"]
};

export function attachTaskDependencies(tasks: MissionTask[], explicitDependencies?: Record<string,string[]>): MissionTask[] {
  const byAgent = new Map(tasks.map(task => [task.agentId, task]));
  const specialists = tasks.filter(task => task.agentId !== "commander");
  const mapped = tasks.map(task => {
    const dependencies = task.agentId === "commander"
      ? specialists.map(item => item.id)
      : (explicitDependencies?.[task.agentId] ?? prerequisites[task.agentId] ?? []).map(id => byAgent.get(id)?.id).filter((id): id is string => Boolean(id));
    return { ...task, dependencyIds: [...new Set(dependencies)].filter(id => id !== task.id) };
  });
  assertAcyclic(mapped);
  return mapped;
}

export function assertAcyclic(tasks: MissionTask[]): void {
  const byId = new Map(tasks.map(task => [task.id, task]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string): void => {
    if (visiting.has(id)) throw new Error("Mission dependency graph contains a cycle.");
    if (visited.has(id)) return;
    visiting.add(id);
    const task = byId.get(id);
    for (const dependencyId of task?.dependencyIds ?? []) {
      if (!byId.has(dependencyId)) throw new Error("Mission dependency references an unknown task: " + dependencyId);
      visit(dependencyId);
    }
    visiting.delete(id);
    visited.add(id);
  };
  for (const task of tasks) visit(task.id);
}

export function getDependencyWaves(tasks: MissionTask[]): string[][] {
  assertAcyclic(tasks);
  const remaining = new Set(tasks.map(task => task.id));
  const completed = new Set<string>();
  const waves: string[][] = [];
  while (remaining.size) {
    const ready = tasks.filter(task => remaining.has(task.id) && (task.dependencyIds ?? []).every(id => completed.has(id))).map(task => task.id);
    if (!ready.length) throw new Error("Mission dependency graph cannot make progress.");
    waves.push(ready);
    for (const id of ready) { remaining.delete(id); completed.add(id); }
  }
  return waves;
}
