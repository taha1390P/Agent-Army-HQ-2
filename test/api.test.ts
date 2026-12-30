import { after, test } from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../src/app.js";
import { store } from "../src/storage/memory-store.js";

const app = await buildApp();
after(async () => { await app.close(); });

test("health endpoint responds", async () => {
  const response = await app.inject({ method: "GET", url: "/health" });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().status, "ok");
});

test("agent registry exposes all 15 roles", async () => {
  const response = await app.inject({ method: "GET", url: "/api/agents" });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().total, 15);
  assert.ok(response.json().agents.some((agent: { id: string }) => agent.id === "commander"));
});

test("mission creation validates input and includes commander", async () => {
  const invalid = await app.inject({ method: "POST", url: "/api/missions", payload: { objective: "tiny" } });
  assert.equal(invalid.statusCode, 400);

  const created = await app.inject({
    method: "POST",
    url: "/api/missions",
    payload: { objective: "Review the architecture and identify the highest-risk improvements." }
  });
  assert.equal(created.statusCode, 201);
  const body = created.json();
  assert.equal(body.mission.tasks.length, 15);
  assert.ok(body.mission.tasks.some((task: { agentId: string }) => task.agentId === "commander"));
});

test("execution is blocked when no provider is configured", async () => {
  const created = await app.inject({
    method: "POST",
    url: "/api/missions",
    payload: { objective: "Check provider configuration before starting a safe test mission." }
  });
  const missionId = created.json().mission.id;
  const response = await app.inject({ method: "POST", url: `/api/missions/${missionId}/run` });
  assert.equal(response.statusCode, 503);
});

test("mission event history records creation", async () => {
  const created = await app.inject({
    method: "POST",
    url: "/api/missions",
    payload: { objective: "Verify mission event history is recorded and readable." }
  });
  const missionId = created.json().mission.id;
  const response = await app.inject({ method: "GET", url: `/api/missions/${missionId}/events` });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().events.length, 1);
  assert.equal(response.json().events[0].type, "mission.created");
});

test("mission queue claims jobs once and completes them", async () => {
  const mission = await store.createMission("Exercise the durable worker queue with a small test mission.", ["commander"], "mock");
  const queued = await store.enqueueMissionJob(mission.id);
  assert.equal(queued.status, "queued");
  const claimed = await store.claimNextMissionJob("test-worker", 10_000);
  assert.equal(claimed?.id, queued.id);
  assert.equal(claimed?.status, "running");
  assert.equal(await store.claimNextMissionJob("second-worker", 10_000), undefined);
  await store.completeMissionJob(queued.id, "test-worker");
  assert.equal((await store.getMissionJob(mission.id))?.status, "completed");
});
