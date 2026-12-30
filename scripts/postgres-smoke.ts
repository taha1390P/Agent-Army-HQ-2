import assert from "node:assert/strict";
import { PostgresStore } from "../src/storage/postgres-store.js";

const connectionString=process.env.DATABASE_URL;
if(!connectionString)throw new Error("DATABASE_URL is required for PostgreSQL integration smoke tests.");

const store=new PostgresStore(connectionString);
try{
 await store.initialize();
 const health=await store.checkHealth();
 assert.equal(health.status,"healthy","all 20 PostgreSQL migrations must be applied");
 assert.equal(health.migrationStatus,"current");
 assert.equal(health.appliedMigrations,20);

 const agents=await store.listAgents();
 assert.equal(agents.length,15,"all 15 agent identities should be persisted");

 const mission=await store.createMission("PostgreSQL integration smoke: verify durable mission data.",["researcher","planner"],"mock");
 const fetched=await store.getMission(mission.id);
 assert.equal(fetched?.tasks.length,2);
 assert.equal((await store.listEvents(mission.id)).length,1);

 const job=await store.enqueueMissionJob(mission.id);
 assert.equal(job.status,"queued");
 assert.equal((await store.getMissionJob(mission.id))?.status,"queued");

 const key="ci-postgres-smoke-"+Date.now();
 await store.saveMemory({scope:"shared",scopeId:"shared",key,content:"PostgreSQL integration persistence check",importance:3});
 const memories=await store.listMemories("shared","shared",100);
 assert.ok(memories.some(memory=>memory.key===key),"shared memory should persist");

 const audit=await store.createSecurityAuditEvent({actorRole:"admin",actorId:"ci-postgres-smoke",method:"GET",path:"/api/operations/readiness",statusCode:200,ip:"127.0.0.1"});
 assert.ok((await store.listSecurityAuditEvents(20)).some(event=>event.id===audit.id),"security audit events should persist");

 const usage=await store.reserveResourceUsage({missionId:mission.id,taskId:mission.tasks[0]!.id,agentId:"researcher",provider:"mock",model:"deterministic-mock",estimatedTokens:42},1000);
 assert.ok(usage,"resource usage reservation should succeed");
 await store.finishResourceUsage(usage.id,{status:"completed",estimatedTokens:42,latencyMs:5,costUsd:null});
 const usageRows=await store.listResourceUsage(mission.id);
 assert.equal(usageRows.length,1);
 assert.equal(usageRows[0]?.status,"completed");
 assert.equal(usageRows[0]?.costUsd,null);

 console.log("PostgreSQL integration smoke passed: 20 migrations, 15 agents, mission/task, queue, shared memory, audit log and resource telemetry.");
 console.log(JSON.stringify({migrations:health.appliedMigrations,agents:agents.length,missionId:mission.id,queue:job.status,memory:true,audit:true,resourceUsage:usageRows.length}));
}finally{
 await store.close();
}
