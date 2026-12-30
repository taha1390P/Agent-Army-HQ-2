import { randomUUID } from "node:crypto";
import { env } from "../config/env.js";
import { runMission } from "./mission-runner.js";
import { store } from "../storage/memory-store.js";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function startMissionWorker() {
  const workerId = `worker-${randomUUID()}`;
  let stopped = false;
  let active = false;
  const loop = async () => {
    while (!stopped) {
      try {
        const job = await store.claimNextMissionJob(workerId, env.WORKER_LEASE_MS);
        if (!job) {
          await sleep(env.WORKER_POLL_INTERVAL_MS);
          continue;
        }
        active = true;
        const heartbeat = setInterval(() => { void store.renewMissionJobLease(job.id, workerId, env.WORKER_LEASE_MS).catch((error) => console.error("Mission lease heartbeat failed:", error)); }, Math.max(3000, Math.floor(env.WORKER_LEASE_MS / 3)));
        try {
          await runMission(job.missionId);
          const mission = await store.getMission(job.missionId);
          if (!mission || mission.status === "completed") {
            await store.completeMissionJob(job.id, workerId);
          } else {
            await store.failMissionJob(job.id, workerId, mission.error ?? "Mission contains failed tasks and will be retried.");
          }
        } catch (error) {
          await store.failMissionJob(job.id, workerId, error instanceof Error ? error.message : "Unknown worker failure");
        } finally {
          clearInterval(heartbeat);
          active = false;
        }
      } catch (error) {
        console.error("Mission worker polling failed:", error);
        await sleep(env.WORKER_POLL_INTERVAL_MS);
      }
    }
  };
  const running = loop();
  return async () => {
    stopped = true;
    while (active) await sleep(100);
    await running;
  };
}
