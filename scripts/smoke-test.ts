import assert from "node:assert/strict";
import {setTimeout as sleep} from "node:timers/promises";

process.env.NODE_ENV="test";
process.env.API_AUTH_TOKEN="agent-army-smoke-admin-token-2026";
process.env.LLM_PROVIDER="mock";
process.env.WORKER_POLL_INTERVAL_MS="250";
process.env.WORKER_LEASE_MS="10000";
process.env.RESOURCE_MAX_MISSION_ESTIMATED_TOKENS="0";
delete process.env.DATABASE_URL;

const [{buildApp},{store},{startMissionWorker}]=await Promise.all([
 import("../src/app.js"),
 import("../src/storage/memory-store.js"),
 import("../src/orchestration/mission-worker.js")
]);
const app=await buildApp();
let stopWorker:(()=>Promise<void>)|undefined;
try{
 const mission=await store.createMission(
  "Run an end-to-end smoke test of specialist execution and Commander synthesis.",
  ["researcher","developer","commander"],
  "mock"
 );
 const job=await store.enqueueMissionJob(mission.id);
 assert.equal(job.status,"queued");
 stopWorker=startMissionWorker();

 const readiness=await app.inject({method:"GET",url:"/api/operations/readiness",headers:{authorization:"Bearer "+process.env.API_AUTH_TOKEN}});
 assert.equal(readiness.statusCode,200);
 assert.equal(readiness.json().operationalReady,true);
 assert.equal(readiness.json().liveMissionReady,false,"mock mode must never be reported as live model readiness");

 const deadline=Date.now()+30_000;
 let completedMission=await store.getMission(mission.id);
 let completedJob=await store.getMissionJob(mission.id);
 while(Date.now()<deadline&&(completedMission?.status!=="completed"||completedJob?.status!=="completed")){
  await sleep(100);
  completedMission=await store.getMission(mission.id);
  completedJob=await store.getMissionJob(mission.id);
 }
 assert.equal(completedMission?.status,"completed","mission should complete through the background worker");
 assert.equal(completedJob?.status,"completed","durable queue job should be acknowledged");
 assert.equal(completedMission?.tasks.length,3);
 assert.ok(completedMission?.tasks.every(task=>task.status==="completed"),"specialists and Commander should finish");
 assert.ok((completedMission?.summary??"").length>40,"Commander should produce an executive summary");
 const events=await store.listEvents(mission.id);
 assert.ok(events.some(event=>event.type==="mission.completed"));
 const usage=await store.listResourceUsage(mission.id);
 assert.equal(usage.length,3,"each specialist and Commander provider call should be tracked");
 assert.ok(usage.every(item=>item.provider==="mock"));
 console.log("E2E smoke test passed: queued mission -> two specialists -> Commander -> QA/resource telemetry -> completed job.");
 console.log(JSON.stringify({missionId:mission.id,status:completedMission.status,completedTasks:completedMission.tasks.length,resourceCalls:usage.length,jobStatus:completedJob.status}));
}finally{
 if(stopWorker)await stopWorker();
 await app.close();
}
