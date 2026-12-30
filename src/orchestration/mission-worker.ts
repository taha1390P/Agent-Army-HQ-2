import { randomUUID } from "node:crypto";
import { env } from "../config/env.js";
import { runMission } from "./mission-runner.js";
import { store } from "../storage/memory-store.js";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
type WorkerState="not_started"|"running"|"stopping"|"stopped";
const workerStatus:{state:WorkerState;workerId:string|null;startedAt:string|null;lastPollAt:string|null;lastErrorAt:string|null;lastHeartbeatAt:string|null;activeJobs:number}={state:"not_started",workerId:null,startedAt:null,lastPollAt:null,lastErrorAt:null,lastHeartbeatAt:null,activeJobs:0};
export function getMissionWorkerStatus(){return{...workerStatus};}

export function startMissionWorker() {
  const workerId = `worker-${randomUUID()}`;
  let stopped = false;
  let active = false;
  workerStatus.state="running";workerStatus.workerId=workerId;workerStatus.startedAt=new Date().toISOString();workerStatus.lastPollAt=null;workerStatus.lastErrorAt=null;workerStatus.lastHeartbeatAt=null;workerStatus.activeJobs=0;
  const loop = async () => {
    while (!stopped) {
      try {
        workerStatus.lastPollAt=new Date().toISOString();
        const job = await store.claimNextMissionJob(workerId, env.WORKER_LEASE_MS);
        if (!job) {
          await sleep(env.WORKER_POLL_INTERVAL_MS);
          continue;
        }
        active = true;workerStatus.activeJobs=1;
        const heartbeat = setInterval(() => { void store.renewMissionJobLease(job.id, workerId, env.WORKER_LEASE_MS).then(()=>{workerStatus.lastHeartbeatAt=new Date().toISOString();}).catch((error) => {workerStatus.lastErrorAt=new Date().toISOString();console.error("Mission lease heartbeat failed:", error);}); }, Math.max(3000, Math.floor(env.WORKER_LEASE_MS / 3)));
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
          active = false;workerStatus.activeJobs=0;
        }
      } catch (error) {
        workerStatus.lastErrorAt=new Date().toISOString();
        console.error("Mission worker polling failed:", error);
        await sleep(env.WORKER_POLL_INTERVAL_MS);
      }
    }
  };
  const running = loop();
  return async () => {
    stopped = true;workerStatus.state="stopping";
    while (active) await sleep(100);
    await running;workerStatus.state="stopped";workerStatus.activeJobs=0;
  };
}
