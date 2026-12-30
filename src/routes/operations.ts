import type {FastifyInstance} from "fastify";
import {AGENTS} from "../agents/registry.js";
import {env,hasLiveProvider,isMockProvider} from "../config/env.js";
import {getProviderStatus} from "../providers/llm.js";
import {getWebResearchStatus} from "../integrations/web-research.js";
import {getImageGenerationStatus} from "../integrations/image-generation.js";
import {getVideoGenerationStatus} from "../integrations/video-generation.js";
import {store} from "../storage/memory-store.js";
import {getMissionWorkerStatus} from "../orchestration/mission-worker.js";
export async function registerOperationsRoutes(app:FastifyInstance):Promise<void>{
 app.get("/api/operations/readiness",async()=>{
  const [storage,agents]=await Promise.all([store.checkHealth(),store.listAgents()]);
  const worker=getMissionWorkerStatus(),provider=getProviderStatus(),research=getWebResearchStatus(),image=getImageGenerationStatus(),video=getVideoGenerationStatus();
  const pollFresh=Boolean(worker.lastPollAt&&Date.now()-Date.parse(worker.lastPollAt)<Math.max(env.WORKER_POLL_INTERVAL_MS*5,60_000));
  const heartbeatFresh=Boolean(worker.lastHeartbeatAt&&Date.now()-Date.parse(worker.lastHeartbeatAt)<Math.max(env.WORKER_LEASE_MS,60_000));
  const workerFresh=worker.activeJobs>0?heartbeatFresh||pollFresh:pollFresh;
  const lastWorkerSuccess=worker.activeJobs>0?(worker.lastHeartbeatAt??worker.lastPollAt):worker.lastPollAt;
  const noRecentWorkerError=!worker.lastErrorAt||!lastWorkerSuccess||Date.parse(worker.lastErrorAt)<=Date.parse(lastWorkerSuccess);
  const workerHealthy=worker.state==="running"&&workerFresh&&noRecentWorkerError;
  const agentHealthy=AGENTS.length===15&&agents.length===15&&new Set(agents.map(a=>a.id)).size===15;
  const storageAvailable=storage.status!=="unhealthy";
  const checks=[
   {id:"agent_roster",status:agentHealthy?"healthy":"failed",required:true,detail:agentHealthy?"All 15 registered agent identities are present.":"Expected 15 unique registered agents."},
   {id:"storage",status:storage.status,required:true,detail:storage.detail,mode:storage.mode,durable:storage.durable,migrationStatus:storage.migrationStatus,appliedMigrations:"appliedMigrations"in storage?storage.appliedMigrations:null,latestMigration:"latestMigration"in storage?storage.latestMigration:null},
   {id:"mission_worker",status:workerHealthy?"healthy":worker.state==="running"?"degraded":"failed",required:true,detail:workerHealthy?"Background worker is running and polling the durable queue.":worker.state==="running"?"Worker poll heartbeat is stale. Inspect worker logs and database connectivity.":"Background worker has not started or has stopped.",workerState:worker.state,activeJobs:worker.activeJobs,lastPollAt:worker.lastPollAt,lastHeartbeatAt:worker.lastHeartbeatAt,lastErrorAt:worker.lastErrorAt},
   {id:"llm_provider",status:hasLiveProvider?"healthy":isMockProvider?"degraded":"degraded",required:false,detail:hasLiveProvider?"Live OpenAI-compatible provider configuration detected.":isMockProvider?"Mock provider is enabled; outputs are not genuine model results.":"Live LLM provider is not configured.",provider:provider.provider,model:provider.model??null},
   {id:"web_research",status:research.configured?"healthy":"degraded",required:false,detail:research.configured?"Web research connector is configured.":"Tavily credentials are not configured."},
   {id:"image_generation",status:image.configured?"healthy":"degraded",required:false,detail:image.configured?"Image generation connector is configured.":"Replicate credentials are not configured.",model:image.model},
   {id:"video_generation",status:video.configured?"healthy":"degraded",required:false,detail:video.configured?"Video generation connector is configured.":"Replicate credentials are not configured.",model:video.model}
  ];
  const operationalReady=agentHealthy&&storageAvailable&&workerHealthy;
  const liveMissionReady=operationalReady&&hasLiveProvider;
  const productionReady=liveMissionReady&&storage.mode==="postgresql"&&storage.migrationStatus==="current";
  return{status:productionReady?"ready":operationalReady?"degraded":"not_ready",checkedAt:new Date().toISOString(),registeredAgents:agents.length,operationalReady,liveMissionReady,productionReady,externalActionsEnabled:false,checks,warnings:checks.filter(c=>c.status!=="healthy").map(c=>c.detail)};
 });
}
