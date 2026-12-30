import { after, test } from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../src/app.js";
import { store } from "../src/storage/memory-store.js";
import { assessReport } from "../src/quality/assessor.js";
import { buildPerformanceAnalytics } from "../src/analytics/performance.js";
import { buildAgentReputation } from "../src/analytics/reputation.js";
import { buildAgentIntelligence } from "../src/analytics/agent-intelligence.js";
import { buildAgentDevelopment } from "../src/analytics/agent-development.js";
import { buildAgentSkillAssessments } from "../src/analytics/skill-assessment.js";
import { buildAgentSpecialization } from "../src/analytics/specialization.js";
import { buildKnowledgeGraph } from "../src/analytics/knowledge-graph.js";
import { retrieveKnowledge } from "../src/analytics/semantic-retrieval.js";
import { selectSharedLessons } from "../src/analytics/cross-agent-learning.js";
import { buildStrategyReview } from "../src/analytics/strategy-advisor.js";
import { compareMissionStrategies } from "../src/analytics/strategy-experiments.js";
import { analyzeStrategyExperiment } from "../src/analytics/strategy-experiment-analysis.js";
import { allocateAgents } from "../src/orchestration/allocator.js";
import { AGENTS } from "../src/agents/registry.js";
import { attachTaskDependencies, getDependencyWaves } from "../src/orchestration/dependency-graph.js";
import { validateMissionPlan } from "../src/orchestration/mission-planner.js";
import { planAdaptiveActions } from "../src/orchestration/adaptive-controller.js";
import { extractDebateConfidence } from "../src/orchestration/debate-engine.js";
import { canAccessPath, canAgentUseTool, withinRateLimit } from "../src/security/access-control.js";

const app = await buildApp();
after(async () => { await app.close(); });

test("security roles enforce least-privilege route and memory access",()=>{
 const admin={role:"admin" as const,id:"operator"},reader={role:"read_only" as const,id:"reader"},agent={role:"agent" as const,id:"researcher"};
 assert.equal(canAccessPath(reader,"GET","/api/missions"),true);
 assert.equal(canAccessPath(reader,"POST","/api/missions"),false);
 assert.equal(canAccessPath(reader,"GET","/api/security/audit"),false);
 assert.equal(canAccessPath(agent,"GET","/api/memory?scope=shared"),true);
 assert.equal(canAccessPath(agent,"GET","/api/memory?scope=agent&scopeId=researcher"),true);
 assert.equal(canAccessPath(agent,"GET","/api/memory?scope=agent&scopeId=developer"),false);
 assert.equal(canAccessPath(agent,"GET","/api/missions"),false);
 assert.equal(canAccessPath(agent,"POST","/api/approvals"),true);
 assert.equal(canAccessPath(agent,"PATCH","/api/approvals/id"),false);
 assert.equal(canAccessPath(admin,"DELETE","/api/missions/id"),true);
});
test("agent tool permissions use a least-privilege allowlist",()=>{
 assert.equal(canAgentUseTool("researcher","web-research"),true);
 assert.equal(canAgentUseTool("researcher","image-generation"),false);
 assert.equal(canAgentUseTool("automation-operator","workflow-automation"),true);
 assert.equal(canAgentUseTool("commander","workflow-automation"),false);
});
test("API rate limiting blocks requests after configured threshold",()=>{
 const key="security-test-"+Date.now();
 assert.equal(withinRateLimit(key,1000,2),true);
 assert.equal(withinRateLimit(key,1001,2),true);
 assert.equal(withinRateLimit(key,1002,2),false);
 assert.equal(withinRateLimit(key,62001,2),true);
});
test("security audit endpoint records API access and is available to admin",async()=>{
 const status=await app.inject({method:"GET",url:"/api/security/status"});
 assert.equal(status.statusCode,200);assert.equal(status.json().rbac,"enabled");
 const audit=await app.inject({method:"GET",url:"/api/security/audit?limit=10"});
 assert.equal(audit.statusCode,200);assert.ok(Array.isArray(audit.json().events));
 assert.ok(audit.json().events.some((event:any)=>event.path==="/api/security/status"));
});
test("high-risk approval decisions require an explanatory note",async()=>{
 const approval=await store.createToolApproval({toolId:"video-generation",requestedByAgentId:"media-director",title:"Sensitive video job",payloadSummary:"Approved sample payload for high-risk action.",risk:"high"});
 const blocked=await app.inject({method:"PATCH",url:"/api/approvals/"+approval.id,payload:{decision:"approved"}});
 assert.equal(blocked.statusCode,400);
 const approved=await app.inject({method:"PATCH",url:"/api/approvals/"+approval.id,payload:{decision:"approved",note:"Reviewed provider cost and intended output."}});
 assert.equal(approved.statusCode,200);assert.equal(approved.json().approval.status,"approved");
});

test("operational readiness reports required and optional dependencies without exposing secrets",async()=>{
 const response=await app.inject({method:"GET",url:"/api/operations/readiness"});
 assert.equal(response.statusCode,200);
 const data=response.json();
 assert.equal(data.registeredAgents,15);
 assert.equal(data.checks.find((x:any)=>x.id==="agent_roster").status,"healthy");
 assert.ok(["healthy","degraded","unhealthy"].includes(data.checks.find((x:any)=>x.id==="storage").status));
 assert.equal(data.checks.find((x:any)=>x.id==="mission_worker").workerState,"not_started");
 assert.equal(data.productionReady,false);
 assert.equal(data.externalActionsEnabled,false);
 const serialized=JSON.stringify(data);
 assert.equal(serialized.includes("API_AUTH_TOKEN"),false);
 assert.equal(serialized.includes("LLM_API_KEY"),false);
 assert.equal(serialized.includes("REPLICATE_API_TOKEN"),false);
});
test("in-memory store preserves concurrent updates to separate mission tasks",async()=>{
 const mission=await store.createMission("Verify concurrent task state updates are not lost.",["researcher","planner","commander"],"mock");
 const researcher=mission.tasks.find(task=>task.agentId==="researcher")!;
 const planner=mission.tasks.find(task=>task.agentId==="planner")!;
 await Promise.all([
  store.updateTask(mission.id,researcher.id,{status:"completed",output:"Research task completed."}),
  store.updateTask(mission.id,planner.id,{status:"completed",output:"Planning task completed."})
 ]);
 const updated=await store.getMission(mission.id);
 assert.equal(updated?.tasks.find(task=>task.id===researcher.id)?.status,"completed");
 assert.equal(updated?.tasks.find(task=>task.id===planner.id)?.status,"completed");
});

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
  assert.ok(body.mission.tasks.length >= 4 && body.mission.tasks.length <= 7);
  assert.ok(body.mission.tasks.some((task: { agentId: string }) => task.agentId === "commander"));
  assert.ok(body.mission.tasks.every((task: { assignmentReason?: string }) => Boolean(task.assignmentReason)));
  assert.equal(body.allocation.mode, "auto");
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
  assert.equal(response.json().events.length, 2);
  assert.equal(response.json().events[0].type, "mission.created");
  assert.match(response.json().events[1].message, /Smart allocation/);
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

test("agent memory API stores private and shared memories", async () => {
  const privateResponse = await app.inject({
    method: "POST",
    url: "/api/memory",
    payload: { scope: "agent", scopeId: "commander", key: "test:commander", content: "Remember to distinguish verified facts from assumptions.", importance: 4 }
  });
  assert.equal(privateResponse.statusCode, 201);
  const sharedResponse = await app.inject({
    method: "POST",
    url: "/api/memory",
    payload: { scope: "shared", scopeId: "shared", key: "test:shared", content: "Use concise executive summaries.", importance: 3 }
  });
  assert.equal(sharedResponse.statusCode, 201);
  const privateList = await app.inject({ method: "GET", url: "/api/memory?scope=agent&scopeId=commander" });
  assert.ok(privateList.json().memories.some((memory: { key: string }) => memory.key === "test:commander"));
  assert.ok(!privateList.json().memories.some((memory: { key: string }) => memory.key === "test:shared"));
  const sharedList = await app.inject({ method: "GET", url: "/api/memory?scope=shared&scopeId=shared" });
  assert.ok(sharedList.json().memories.some((memory: { key: string }) => memory.key === "test:shared"));
});

test("agent memory API rejects unknown agent scopes", async () => {
  const response = await app.inject({
    method: "POST",
    url: "/api/memory",
    payload: { scope: "agent", scopeId: "not-an-agent", key: "bad", content: "This must be rejected." }
  });
  assert.equal(response.statusCode, 400);
});

test("HQ dashboard is served at root", async () => {
  const response = await app.inject({ method: "GET", url: "/" });
  assert.equal(response.statusCode, 200);
  assert.match(response.headers["content-type"] ?? "", /text\/html/);
  assert.match(response.body, /AGENT ARMY/);
  assert.match(response.body, /MISSION CONTROL/);
  assert.match(response.body, /WEB RESEARCH/);
  assert.match(response.body, /VIDEO GENERATION/);
});


test("tool registry is visible and explicitly non-executable", async () => {
  const response = await app.inject({ method:"GET", url:"/api/tools" });
  assert.equal(response.statusCode,200);
  assert.equal(response.json().executionEnabled,false);
  assert.equal(response.json().tools.length,5);
  assert.ok(response.json().tools.filter((tool:{id:string})=>tool.id!=="web-research").every((tool:{executionEnabled:boolean})=>tool.executionEnabled===false));
});

test("tool approval lifecycle records a human decision without executing tools", async () => {
  const created = await app.inject({ method:"POST", url:"/api/approvals", payload:{
    toolId:"web-research", requestedByAgentId:"researcher", title:"Research market options",
    payloadSummary:"Search public sources and prepare a cited comparison."
  }});
  assert.equal(created.statusCode,201);
  assert.equal(created.json().approval.status,"pending");
  const id=created.json().approval.id;
  const decided=await app.inject({ method:"PATCH", url:"/api/approvals/"+id, payload:{decision:"approved",note:"Approved for scoped public research."} });
  assert.equal(decided.statusCode,200);
  assert.equal(decided.json().approval.status,"approved");
  assert.match(decided.json().message,/does not execute/);
  const duplicate=await app.inject({ method:"PATCH", url:"/api/approvals/"+id, payload:{decision:"rejected"} });
  assert.equal(duplicate.statusCode,404);
});

test("tool approvals reject unknown tools and agents", async () => {
  const unknownTool=await app.inject({method:"POST",url:"/api/approvals",payload:{toolId:"shell-root",requestedByAgentId:"researcher",title:"Run command",payloadSummary:"Execute arbitrary shell commands."}});
  assert.equal(unknownTool.statusCode,400);
  const unknownAgent=await app.inject({method:"POST",url:"/api/approvals",payload:{toolId:"web-research",requestedByAgentId:"ghost",title:"Research sources",payloadSummary:"Search public sources for information."}});
  assert.equal(unknownAgent.statusCode,400);
});


test("provider status never exposes API credentials", async () => {
  const response = await app.inject({ method:"GET", url:"/api/system/provider" });
  assert.equal(response.statusCode,200);
  assert.equal(typeof response.json().keyPresent,"boolean");
  assert.ok(!JSON.stringify(response.json()).includes(process.env.LLM_API_KEY ?? "__no_key__") || !process.env.LLM_API_KEY);
  assert.equal("apiKey" in response.json(),false);
});
test("provider test endpoint reports missing configuration safely", async () => {
  const response = await app.inject({ method:"POST", url:"/api/system/provider/test" });
  if (response.statusCode === 409) {
    assert.equal(response.json().ok,false);
    assert.match(response.json().error,/not configured/i);
  } else {
    assert.ok([200,502].includes(response.statusCode));
  }
});

test("research status is safe and reports configuration without credentials", async () => {
  const response = await app.inject({ method: "GET", url: "/api/research/status" });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().provider, "tavily");
  assert.equal(typeof response.json().configured, "boolean");
  assert.equal("apiKey" in response.json(), false);
  assert.equal("secret" in response.json(), false);
});

test("research endpoint validates requests before attempting a provider call", async () => {
  const response = await app.inject({ method: "POST", url: "/api/research/search", payload: { query: "x", approvalId: "not-a-uuid" } });
  assert.equal(response.statusCode, 400);
});

test("approved web research permissions are atomically consumed once", async () => {
  const created = await store.createToolApproval({
    toolId: "web-research",
    requestedByAgentId: "researcher",
    title: "One-time research approval",
    payloadSummary: "Compare public sources about renewable energy storage.",
    risk: "medium"
  });
  const approved = await store.decideToolApproval(created.id, "approved", "Exact query approved.");
  assert.equal(approved?.status, "approved");
  const consumed = await store.consumeToolApproval(created.id);
  assert.equal(consumed?.status, "executed");
  assert.equal(await store.consumeToolApproval(created.id), undefined);
  assert.equal((await store.getToolApproval(created.id))?.status, "executed");
});

test("research search rejects pending and query-mismatched approvals", async () => {
  const created = await store.createToolApproval({
    toolId: "web-research",
    requestedByAgentId: "researcher",
    title: "Scoped research test",
    payloadSummary: "Compare public sources about battery recycling.",
    risk: "medium"
  });
  const pending = await app.inject({
    method: "POST",
    url: "/api/research/search",
    payload: { approvalId: created.id, query: "Compare public sources about battery recycling." }
  });
  assert.equal(pending.statusCode, 403);
  await store.decideToolApproval(created.id, "approved", "Approved exact query.");
  const mismatch = await app.inject({
    method: "POST",
    url: "/api/research/search",
    payload: { approvalId: created.id, query: "Find the best gaming laptops." }
  });
  assert.equal(mismatch.statusCode, 403);
  assert.equal((await store.getToolApproval(created.id))?.status, "approved");
});


test("image generation status does not expose credentials",async()=>{const r=await app.inject({method:"GET",url:"/api/images/status"});assert.equal(r.statusCode,200);assert.equal(r.json().provider,"replicate");assert.equal(typeof r.json().configured,"boolean");assert.equal("apiKey" in r.json(),false);assert.equal("token" in r.json(),false)});
test("image generation requires an approved exact prompt",async()=>{const a=await store.createToolApproval({toolId:"image-generation",requestedByAgentId:"image-creator",title:"Test image",payloadSummary:"A cinematic mountain landscape at sunrise.",risk:"medium"});const pending=await app.inject({method:"POST",url:"/api/images/generate",payload:{approvalId:a.id,prompt:a.payloadSummary}});assert.equal(pending.statusCode,403);await store.decideToolApproval(a.id,"approved","Exact prompt approved.");const mismatch=await app.inject({method:"POST",url:"/api/images/generate",payload:{approvalId:a.id,prompt:"A different image prompt entirely."}});assert.equal(mismatch.statusCode,403);assert.equal((await store.getToolApproval(a.id))?.status,"approved")});
test("image generation handles missing provider without consuming approval",async()=>{const a=await store.createToolApproval({toolId:"image-generation",requestedByAgentId:"image-creator",title:"Configured image test",payloadSummary:"Create a detailed cinematic image of a futuristic city.",risk:"medium"});await store.decideToolApproval(a.id,"approved","Approved exact prompt.");const r=await app.inject({method:"POST",url:"/api/images/generate",payload:{approvalId:a.id,prompt:a.payloadSummary}});if(r.statusCode===409)assert.equal((await store.getToolApproval(a.id))?.status,"approved");else assert.ok([200,502].includes(r.statusCode))});

test("video generation status does not expose credentials", async () => {
  const response = await app.inject({ method: "GET", url: "/api/videos/status" });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().provider, "replicate");
  assert.equal(typeof response.json().configured, "boolean");
  assert.equal("apiKey" in response.json(), false);
  assert.equal("token" in response.json(), false);
});

test("video generation requires an approved exact prompt", async () => {
  const approval = await store.createToolApproval({ toolId: "video-generation", requestedByAgentId: "media-director", title: "Test video", payloadSummary: "A cinematic drone shot over a futuristic coastal city at sunset.", risk: "high" });
  const pending = await app.inject({ method: "POST", url: "/api/videos/generate", payload: { approvalId: approval.id, prompt: approval.payloadSummary } });
  assert.equal(pending.statusCode, 403);
  await store.decideToolApproval(approval.id, "approved", "Exact video prompt approved.");
  const mismatch = await app.inject({ method: "POST", url: "/api/videos/generate", payload: { approvalId: approval.id, prompt: "A different video prompt for testing purposes." } });
  assert.equal(mismatch.statusCode, 403);
  assert.equal((await store.getToolApproval(approval.id))?.status, "approved");
});


test("agents can exchange direct messages and mark them read", async () => {
  const sent = await app.inject({
    method: "POST",
    url: "/api/messages",
    payload: {
      senderAgentId: "researcher",
      recipientAgentId: "architect",
      kind: "handoff",
      subject: "Research findings ready",
      content: "Review these findings before finalizing the architecture."
    }
  });
  assert.equal(sent.statusCode, 201);
  const messageId = sent.json().message.id;
  const inbox = await app.inject({ method: "GET", url: "/api/agents/architect/messages" });
  assert.ok(inbox.json().messages.some((message: { id: string }) => message.id === messageId));
  const read = await app.inject({ method: "PATCH", url: "/api/messages/" + messageId, payload: { status: "read" } });
  assert.equal(read.statusCode, 200);
  assert.equal(read.json().message.status, "read");
});

test("agent broadcasts fan out to all other registered agents", async () => {
  const response = await app.inject({
    method: "POST",
    url: "/api/messages",
    payload: {
      senderAgentId: "commander",
      recipientAgentId: "architect",
      kind: "broadcast",
      subject: "Mission coordination update",
      content: "Please synchronize your specialist findings."
    }
  });
  assert.equal(response.statusCode, 201);
  assert.equal(response.json().deliveredTo, 14);
  assert.equal(response.json().messages.length, 14);
});

test("agent messages reject unknown agents and self-messaging", async () => {
  const unknown = await app.inject({
    method: "POST",
    url: "/api/messages",
    payload: { senderAgentId: "ghost", recipientAgentId: "commander", kind: "question", subject: "Invalid sender", content: "This should be rejected." }
  });
  assert.equal(unknown.statusCode, 400);
  const self = await app.inject({
    method: "POST",
    url: "/api/messages",
    payload: { senderAgentId: "commander", recipientAgentId: "commander", kind: "question", subject: "Self message", content: "This should be rejected." }
  });
  assert.equal(self.statusCode, 400);
});

test("quality assessor flags empty and placeholder reports", () => {
  const empty = assessReport("   ");
  assert.equal(empty.verdict, "fail");
  assert.ok(empty.flags.includes("empty_report"));
  const placeholder = assessReport("This report contains enough words to evaluate the quality of this output. ".repeat(5) + "TODO");
  assert.ok(placeholder.flags.includes("placeholder_text"));
  assert.ok(placeholder.score < 100);
});

test("quality review API evaluates completed mission reports and lists persisted reviews", async () => {
  const mission = await store.createMission("Validate report quality review flow end to end.", ["writer", "commander"], "mock");
  const task = mission.tasks.find(item => item.agentId === "writer");
  assert.ok(task);
  await store.updateTask(mission.id, task!.id, { status: "completed", output: "This is a sufficiently detailed specialist report. It explains the assumptions, limitations, and next steps for the mission. The analysis is structured and provides useful details for the commander to evaluate." });
  const reviewed = await app.inject({ method: "POST", url: `/api/quality/review/${mission.id}` });
  assert.equal(reviewed.statusCode, 201);
  assert.equal(reviewed.json().reviewed, 1);
  assert.ok(reviewed.json().reviews[0].score >= 0);
  const listed = await app.inject({ method: "GET", url: `/api/quality/reviews?missionId=${mission.id}` });
  assert.equal(listed.statusCode, 200);
  assert.equal(listed.json().reviews.length, 1);
  assert.equal(listed.json().reviews[0].agentId, "writer");
});

test("performance analytics ranks agents using recorded task and QA data", async () => {
  const mission = await store.createMission("Collect enough structured data to evaluate specialist performance.", ["architect", "commander"], "mock");
  const task = mission.tasks.find(item => item.agentId === "architect");
  assert.ok(task);
  await store.updateTask(mission.id, task!.id, { status: "completed", output: "A completed report with measurable output." });
  const assessment = assessReport("This is a detailed report that describes the task outcome, assumptions and limitations. It contains enough context for a reviewer to understand the result and decide what should happen next.");
  await store.createQualityReview({ missionId: mission.id, taskId: task!.id, agentId: "architect", score: 90, verdict: "pass", flags: [], summary: "Strong structural quality." });
  const response = await app.inject({ method: "GET", url: "/api/analytics/agents" });
  assert.equal(response.statusCode, 200);
  const writer = response.json().agents.find((agent: { agentId: string }) => agent.agentId === "architect");
  assert.equal(writer.completedTasks, 1);
  assert.equal(writer.reviews, 1);
  assert.equal(writer.averageQuality, 90);
  assert.equal(writer.successRate, 100);
  assert.ok(writer.performanceIndex > 0);
  assert.equal(typeof assessment.score, "number");
});

test("analytics overview reports aggregate mission and review totals", async () => {
  const response = await app.inject({ method: "GET", url: "/api/analytics/overview" });
  assert.equal(response.statusCode, 200);
  assert.equal(typeof response.json().missions, "number");
  assert.equal(typeof response.json().qualityReviews, "number");
});

test("performance analytics returns no invented scores for agents without history", () => {
  const result = buildPerformanceAnalytics([], []);
  const writer = result.agents.find(agent => agent.agentId === "writer");
  assert.ok(writer);
  assert.equal(writer!.averageQuality, null);
  assert.equal(writer!.performanceIndex, null);
  assert.equal(writer!.confidence, "low");
});

test("QA signals create pending lessons and only human-approved lessons enter retrieval",async()=>{
const mission=await store.createMission("Create a lesson from a structural report quality signal.",["tester","commander"],"mock"),task=mission.tasks.find(x=>x.agentId==="tester")!;
const review=await store.createQualityReview({missionId:mission.id,taskId:task.id,agentId:"tester",score:55,verdict:"revise",flags:["too_short","limitations_not_explicit"],summary:"Needs more detail."});
const{buildLessonsFromReview}=await import("../src/learning/lesson-builder.js"),items=buildLessonsFromReview(review);assert.equal(items.length,2);for(const item of items)await store.createAgentLesson(item);
const pending=await app.inject({method:"GET",url:"/api/lessons?agentId=tester&status=pending"});assert.equal(pending.statusCode,200);assert.equal(pending.json().lessons.length,2);assert.equal((await store.listAgentLessons("tester","approved")).length,0);
const id=pending.json().lessons[0].id,approved=await app.inject({method:"PATCH",url:"/api/lessons/"+id+"/review",payload:{decision:"approved"}});assert.equal(approved.statusCode,200);assert.equal(approved.json().lesson.status,"approved");assert.equal((await store.listAgentLessons("tester","approved")).length,1);
assert.equal((await app.inject({method:"PATCH",url:"/api/lessons/"+id+"/review",payload:{decision:"rejected"}})).statusCode,404);
});
test("lesson API rejects invalid filters, agents and decisions",async()=>{assert.equal((await app.inject({method:"GET",url:"/api/lessons?agentId=unknown"})).statusCode,400);assert.equal((await app.inject({method:"GET",url:"/api/lessons?status=trusted"})).statusCode,400);assert.equal((await app.inject({method:"PATCH",url:"/api/lessons/not-a-uuid/review",payload:{decision:"approved"}})).statusCode,400);});

test("smart allocator selects relevant experts and always includes Commander",()=>{
 const agents=AGENTS.map(agent=>({...agent,status:"idle" as const}));
 const result=allocateAgents("Build a secure backend API, implement authentication and test vulnerabilities.",agents,[],[],"auto");
 assert.ok(result.agentIds.includes("commander"));assert.ok(result.agentIds.includes("developer"));assert.ok(result.agentIds.includes("security"));assert.ok(result.agentIds.includes("tester"));assert.ok(result.agentIds.length<=7);
});
test("smart allocator excludes disabled agents and provides a fallback team",()=>{
 const agents=AGENTS.map(agent=>({...agent,status:(agent.id==="planner"?"disabled":"idle") as "idle"|"disabled"}));
 const result=allocateAgents("Help me make progress on this broad objective without a specific domain.",agents,[],[],"auto");
 assert.ok(!result.agentIds.includes("planner"));assert.ok(result.agentIds.includes("commander"));assert.ok(result.agentIds.length>=4);
});
test("mission creation supports explicit all and manual team selection",async()=>{
 const all=await app.inject({method:"POST",url:"/api/missions",payload:{objective:"Create a full team mission for all specialists.",selectionMode:"all"}});
 assert.equal(all.statusCode,201);assert.equal(all.json().mission.tasks.length,15);assert.equal(all.json().allocation.mode,"all");
 const manual=await app.inject({method:"POST",url:"/api/missions",payload:{objective:"Use a manually selected engineering team.",selectionMode:"manual",agentIds:["developer","tester"]}});
 assert.equal(manual.statusCode,201);assert.deepEqual(manual.json().mission.tasks.map((t:{agentId:string})=>t.agentId),["commander","developer","tester"]);
 assert.equal((await app.inject({method:"POST",url:"/api/missions",payload:{objective:"Manual mode without a team list.",selectionMode:"manual"}})).statusCode,400);
});

test("dependency graph orders engineering work and puts Commander last", () => {
  const tasks = attachTaskDependencies(["commander","developer","architect","tester","reviewer","qa-monitor"].map(agentId => ({id:"task-"+agentId,agentId,title:agentId,status:"queued" as const})));
  const byAgent = new Map(tasks.map(task => [task.agentId,task]));
  assert.deepEqual(byAgent.get("developer")?.dependencyIds,["task-architect"]);
  assert.deepEqual(byAgent.get("tester")?.dependencyIds,["task-developer"]);
  assert.deepEqual(byAgent.get("reviewer")?.dependencyIds,["task-developer"]);
  assert.deepEqual(new Set(byAgent.get("qa-monitor")?.dependencyIds),new Set(["task-reviewer","task-tester"]));
  assert.equal(byAgent.get("commander")?.dependencyIds?.length,5);
  const waves = getDependencyWaves(tasks);
  assert.ok(waves.findIndex(wave=>wave.includes("task-architect")) < waves.findIndex(wave=>wave.includes("task-developer")));
  assert.ok(waves.at(-1)?.includes("task-commander"));
});
test("dependency graph handles omitted specialists and rejects cycles", () => {
  const tasks = attachTaskDependencies(["commander","tester"].map(agentId => ({id:"id-"+agentId,agentId,title:agentId,status:"queued" as const})));
  assert.deepEqual(tasks.find(task=>task.agentId==="tester")?.dependencyIds,[]);
  assert.throws(()=>getDependencyWaves([{id:"a",agentId:"a",title:"A",status:"queued",dependencyIds:["b"]},{id:"b",agentId:"b",title:"B",status:"queued",dependencyIds:["a"]}]),/cycle/i);
});

test("dynamic mission planner validates allowed agents and dependencies",()=>{const p=validateMissionPlan({rationale:"A compact, testable plan for this objective.",tasks:[{agentId:"architect",title:"Design architecture",brief:"Define the system boundaries, components and technical decisions.",acceptanceCriteria:["Components and interfaces are explicitly described."],dependsOn:[]},{agentId:"developer",title:"Implement solution",brief:"Implement the solution according to the agreed architecture and constraints.",acceptanceCriteria:["Implementation follows the architecture and compiles."],dependsOn:["architect"]}]},["architect","developer"]);assert.equal(p.tasks.length,2);assert.deepEqual(p.tasks[1]?.dependsOn,["architect"]);});
test("dynamic mission planner rejects unauthorized agents, missing dependencies and cycles",()=>{const t=(agentId:string,dependsOn:string[])=>({agentId,title:"A valid task title",brief:"A sufficiently detailed task brief for the specialist.",acceptanceCriteria:["A clear and measurable acceptance criterion."],dependsOn});assert.throws(()=>validateMissionPlan({rationale:"A valid rationale for this plan.",tasks:[t("intruder",[])]},["architect"]),/unauthorized/i);assert.throws(()=>validateMissionPlan({rationale:"A valid rationale for this plan.",tasks:[t("architect",["missing"])]},["architect"]),/not part/i);assert.throws(()=>validateMissionPlan({rationale:"A valid rationale for this plan.",tasks:[t("architect",["developer"]),t("developer",["architect"])]},["architect","developer"]),/cycle/i);});

test("adaptive controller retries failures once and unblocks dependent tasks",()=>{const mission={id:"m",objective:"test",status:"failed" as const,createdAt:"2026-01-01",updatedAt:"2026-01-01",executionMode:"mock" as const,tasks:[{id:"a",agentId:"architect",title:"Architecture",status:"failed" as const,error:"Provider timeout",revisionCount:0},{id:"b",agentId:"developer",title:"Implementation",status:"failed" as const,error:"Blocked because prerequisite task Architecture failed.",dependencyIds:["a"],revisionCount:0}]};const actions=planAdaptiveActions(mission,[]);assert.deepEqual(actions.map(x=>x.action),["retry","unblock"]);assert.equal(actions[0]?.nextRevisionCount,1);});
test("adaptive controller revises low-quality work and refreshes completed descendants",()=>{const mission={id:"m",objective:"test",status:"completed" as const,createdAt:"2026-01-01",updatedAt:"2026-01-01",executionMode:"mock" as const,tasks:[{id:"a",agentId:"researcher",title:"Research",status:"completed" as const,revisionCount:0},{id:"b",agentId:"writer",title:"Report",status:"completed" as const,dependencyIds:["a"],revisionCount:0}]};const reviews=[{id:"q",missionId:"m",taskId:"a",agentId:"researcher",score:42,verdict:"revise" as const,flags:[],summary:"Low score",createdAt:"2026-01-01"}];const actions=planAdaptiveActions(mission,reviews);assert.deepEqual(actions.map(x=>x.action),["revise","refresh"]);});
test("adaptive controller respects revision limits and does not retry blocked work without recovering prerequisites",()=>{const mission={id:"m",objective:"test",status:"failed" as const,createdAt:"2026-01-01",updatedAt:"2026-01-01",executionMode:"mock" as const,tasks:[{id:"a",agentId:"architect",title:"Architecture",status:"failed" as const,error:"Provider timeout",revisionCount:1},{id:"b",agentId:"developer",title:"Implementation",status:"failed" as const,error:"Blocked because prerequisite task Architecture failed.",dependencyIds:["a"],revisionCount:0}]};assert.deepEqual(planAdaptiveActions(mission,[]),[]);});
test("mission control endpoint exposes bounded adaptive policy and current actions",async()=>{const mission=await store.createMission("Inspect adaptive control policy and available actions.",["architect","commander"],"mock");const response=await app.inject({method:"GET",url:"/api/missions/"+mission.id+"/control"});assert.equal(response.statusCode,200);assert.equal(response.json().policy.maxRevisionsPerTask,1);assert.deepEqual(response.json().actions,[]);});

test("debate confidence parser clamps model-provided values",()=>{assert.equal(extractDebateConfidence("Decision\\nconfidence: 87"),87);assert.equal(extractDebateConfidence("confidence: 140"),100);assert.equal(extractDebateConfidence("no confidence provided"),50);});
test("mission debates endpoint returns an empty persisted debate list",async()=>{const mission=await store.createMission("Inspect multi-agent debate history for this mission.",["commander","researcher","reviewer"],"mock");const response=await app.inject({method:"GET",url:"/api/missions/"+mission.id+"/debates"});assert.equal(response.statusCode,200);assert.deepEqual(response.json().debates,[]);});
test("debate endpoint rejects a mission without two completed specialist reports",async()=>{const mission=await store.createMission("Debate endpoint precondition validation.",["commander","researcher"],"mock");const response=await app.inject({method:"POST",url:"/api/missions/"+mission.id+"/debate",payload:{topic:"Which approach is safer?"}});assert.ok([409,503].includes(response.statusCode));});

test("reputation leaves agents with no evidence unrated",()=>{const result=buildAgentReputation([],[]);const item=result.agents.find(x=>x.agentId==="researcher");assert.ok(item);assert.equal(item?.trustScore,null);assert.equal(item?.status,"unrated");assert.equal(item?.confidence,"none");});
test("reputation shrinks small samples toward neutral and becomes evidence-sensitive",()=>{const mission={id:"rep-m",objective:"reputation sample",status:"completed" as const,createdAt:"2026-01-01",updatedAt:"2026-01-01",executionMode:"mock" as const,tasks:[{id:"r1",agentId:"researcher",title:"Research",status:"completed" as const,finishedAt:"2026-01-02"},{id:"r2",agentId:"researcher",title:"Research",status:"failed" as const,finishedAt:"2026-01-03"},{id:"r3",agentId:"researcher",title:"Research",status:"completed" as const,finishedAt:"2026-01-04"},{id:"r4",agentId:"researcher",title:"Research",status:"completed" as const,finishedAt:"2026-01-05"}]};const reviews=[{id:"q1",missionId:"rep-m",taskId:"r1",agentId:"researcher",score:90,verdict:"pass" as const,flags:[],summary:"good",createdAt:"2026-01-02"},{id:"q2",missionId:"rep-m",taskId:"r2",agentId:"researcher",score:80,verdict:"pass" as const,flags:[],summary:"good",createdAt:"2026-01-03"},{id:"q3",missionId:"rep-m",taskId:"r3",agentId:"researcher",score:90,verdict:"pass" as const,flags:[],summary:"good",createdAt:"2026-01-04"},{id:"q4",missionId:"rep-m",taskId:"r4",agentId:"researcher",score:90,verdict:"pass" as const,flags:[],summary:"good",createdAt:"2026-01-05"}];const item=buildAgentReputation([mission],reviews).agents.find(x=>x.agentId==="researcher");assert.ok(item);assert.equal(item?.evidenceCount,4);assert.equal(item?.confidence,"medium");assert.equal(item?.rawScore,84);assert.equal(item?.trustScore,67);assert.equal(item?.status,"steady");});
test("reputation uses task outcomes when QA is absent",()=>{const mission={id:"rep-f",objective:"failure sample",status:"failed" as const,createdAt:"2026-01-01",updatedAt:"2026-01-01",executionMode:"mock" as const,tasks:[1,2,3,4].map((n)=>({id:"f"+n,agentId:"tester",title:"Test",status:"failed" as const}))};const item=buildAgentReputation([mission],[]).agents.find(x=>x.agentId==="tester");assert.ok(item);assert.equal(item?.rawScore,0);assert.equal(item?.trustScore,25);assert.equal(item?.status,"low-trust");});
test("reputation endpoint returns a complete roster without inventing scores",async()=>{const response=await app.inject({method:"GET",url:"/api/reputation/agents"});assert.equal(response.statusCode,200);assert.equal(response.json().agents.length,14);assert.ok(response.json().agents.every((x:{agentId:string;trustScore:number|null})=>x.agentId!=="commander"&&(x.trustScore===null||typeof x.trustScore==="number")));});

test("specialization leaves skills unproven without matching task evidence",()=>{const result=buildAgentSpecialization([],[]);const developer=result.agents.find(x=>x.agentId==="developer");assert.ok(developer);assert.ok(developer?.skills.every(skill=>skill.proficiency===null&&skill.status==="unproven"));});
test("specialization grows skill evidence only from matching completed or failed tasks",()=>{const mission={id:"skill-m",objective:"Implement TypeScript API and debug backend bug",status:"completed" as const,createdAt:"2026-01-01",updatedAt:"2026-01-01",executionMode:"mock" as const,tasks:[{id:"s1",agentId:"developer",title:"Implement TypeScript API",taskBrief:"Build backend endpoint in TypeScript",status:"completed" as const,finishedAt:"2026-01-02"},{id:"s2",agentId:"developer",title:"Debug backend bug",taskBrief:"Fix backend API issue",status:"failed" as const,finishedAt:"2026-01-03"},{id:"s3",agentId:"developer",title:"Write product copy",taskBrief:"Create a marketing article",status:"completed" as const,finishedAt:"2026-01-04"}]};const reviews=[{id:"sq1",missionId:"skill-m",taskId:"s1",agentId:"developer",score:90,verdict:"pass" as const,flags:[],summary:"good",createdAt:"2026-01-02"}];const result=buildAgentSpecialization([mission],reviews,"Please improve TypeScript backend API");const developer=result.agents.find(x=>x.agentId==="developer");const typescript=developer?.skills.find(x=>x.id==="typescript");const backend=developer?.skills.find(x=>x.id==="backend");assert.equal(typescript?.evidenceCount,1);assert.equal(typescript?.status,"emerging");assert.equal(typescript?.objectiveMatch,true);assert.equal(backend?.evidenceCount,2);assert.equal(backend?.completedTasks,1);assert.equal(backend?.failedTasks,1);});
test("specialization endpoint returns all specialist profiles",async()=>{const response=await app.inject({method:"GET",url:"/api/specialization/agents"});assert.equal(response.statusCode,200);assert.equal(response.json().agents.length,14);assert.ok(response.json().agents.every((x:{skills:unknown[]})=>x.skills.length>=2));});

test("knowledge graph derives bounded evidence links from task and QA history", async () => {
  const mission = await store.createMission("Review API security architecture and authentication.", ["commander", "security", "researcher"], "mock");
  const securityTask = mission.tasks.find(task => task.agentId === "security")!;
  const researchTask = mission.tasks.find(task => task.agentId === "researcher")!;
  await store.updateTask(mission.id, securityTask.id, { status: "completed", title: "Review API security authentication" });
  await store.updateTask(mission.id, researchTask.id, { status: "failed", title: "Research API security authentication" });
  await store.createQualityReview({ missionId: mission.id, taskId: securityTask.id, agentId: "security", score: 88, verdict: "pass", flags: [], summary: "Passed review." });
  await store.createQualityReview({ missionId: mission.id, taskId: researchTask.id, agentId: "researcher", score: 20, verdict: "fail", flags: ["short"], summary: "Failed review." });
  const graph = buildKnowledgeGraph([ (await store.getMission(mission.id))! ], await store.listQualityReviews(mission.id), 100);
  assert.ok(graph.nodes.some(node => node.type === "agent" && node.id === "agent:security"));
  assert.ok(graph.nodes.some(node => node.type === "concept" && node.label === "security"));
  assert.ok(graph.edges.some(edge => edge.relation === "contributed_to" && edge.status === "supported"));
  assert.ok(graph.edges.some(edge => edge.relation === "contributed_to" && edge.status === "failed"));
  assert.ok(graph.nodes.length <= 100);
});

test("knowledge graph API validates limits and returns graph summary", async () => {
  const invalid = await app.inject({ method: "GET", url: "/api/knowledge-graph?limit=999" });
  assert.equal(invalid.statusCode, 400);
  const response = await app.inject({ method: "GET", url: "/api/knowledge-graph?limit=40" });
  assert.equal(response.statusCode, 200);
  assert.equal(typeof response.json().summary.nodes, "number");
  assert.ok(Array.isArray(response.json().nodes));
  assert.ok(Array.isArray(response.json().edges));
});

test("hybrid knowledge retrieval expands Persian and English concepts", () => {
  const memories = [{ id:"m1", scope:"shared" as const, scopeId:"shared", key:"security:review", content:"Authentication and authorization controls must be checked before deployment.", importance:5, createdAt:"2026-01-01T00:00:00.000Z", updatedAt:"2026-01-02T00:00:00.000Z" }];
  const result = retrieveKnowledge("بررسی امنیت و احراز هویت", memories, [], 5);
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].id, "m1");
  assert.ok(result.results[0].score > 0);
  assert.equal(result.method, "hybrid-lexical-v1");
  assert.match(result.disclaimer, /not vector-embedding/i);
});

test("retrieval includes completed task reports but excludes unfinished tasks", () => {
  const mission = { id:"mission-r", objective:"Review database performance", status:"completed" as const, createdAt:"2026-01-01T00:00:00.000Z", updatedAt:"2026-01-02T00:00:00.000Z", executionMode:"mock" as const, tasks:[
    { id:"task-done", agentId:"developer", title:"Database optimization", status:"completed" as const, output:"Postgres indexes improved query performance and reduced latency." },
    { id:"task-running", agentId:"developer", title:"Database secrets", status:"running" as const, output:"Database password is not available." }
  ] };
  const result = retrieveKnowledge("database performance", [], [mission], 10);
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].id, "task-done");
  assert.equal(result.results[0].evidence, "completed_task_report");
});

test("memory search API validates input and returns ranked results", async () => {
  const bad = await app.inject({ method:"POST", url:"/api/memory/search", payload:{ query:"x" } });
  assert.equal(bad.statusCode,400);
  const saved = await app.inject({ method:"POST", url:"/api/memory", payload:{ scope:"shared", scopeId:"shared", key:"test:semantic-search", content:"Security authentication and access control checklist.", importance:5 } });
  assert.equal(saved.statusCode,201);
  const response = await app.inject({ method:"POST", url:"/api/memory/search", payload:{ query:"امنیت احراز هویت", limit:5 } });
  assert.equal(response.statusCode,200);
  assert.ok(response.json().results.some((item:{id:string})=>item.id===saved.json().memory.id));
});

test("cross-agent learning shares only approved relevant lessons from other agents", () => {
  const agent = { id:"developer", name:"Dev", title:"Developer", description:"Builds software", capabilities:["typescript","api","debugging"], systemPrompt:"" };
  const lessons = [
    { id:"l1", agentId:"security", missionId:"m1", taskId:"t1", lessonKey:"api-auth", category:"quality" as const, lesson:"Validate API authorization before exposing sensitive endpoints.", evidence:"QA pass after adding authorization checks.", tags:["api","security","authorization"], status:"approved" as const, createdAt:"2026-01-02T00:00:00.000Z" },
    { id:"l2", agentId:"researcher", missionId:"m2", taskId:"t2", lessonKey:"botany", category:"workflow" as const, lesson:"Classify plant species by leaf shape.", evidence:"Reviewed field notes.", tags:["botany"], status:"approved" as const, createdAt:"2026-01-03T00:00:00.000Z" },
    { id:"l3", agentId:"tester", missionId:"m3", taskId:"t3", lessonKey:"unapproved", category:"quality" as const, lesson:"Never skip regression tests.", evidence:"Pending review.", tags:["api","testing"], status:"pending" as const, createdAt:"2026-01-04T00:00:00.000Z" }
  ];
  const result = selectSharedLessons(agent, [], lessons.filter(x=>x.status==="approved"), "API authorization endpoint", 5);
  assert.equal(result.length,1);
  assert.equal(result[0].id,"l1");
  assert.equal(result[0].sourceAgentId,"security");
  assert.ok(result[0].relevance>0);
});

test("shared learning API validates agent and query", async () => {
  const bad = await app.inject({method:"GET",url:"/api/learning/shared?agentId=unknown&query=api"});
  assert.equal(bad.statusCode,404);
  const invalid = await app.inject({method:"GET",url:"/api/learning/shared?agentId=developer&query=x"});
  assert.equal(invalid.statusCode,400);
});

test("strategy advisor grounds recommendations in failures, QA and missing criteria", () => {
  const mission = { id:"strategy-1", objective:"Build a secure API", status:"completed" as const, createdAt:"2026-01-01T00:00:00.000Z", updatedAt:"2026-01-02T00:00:00.000Z", executionMode:"mock" as const, tasks:[
    { id:"s1", agentId:"developer", title:"Implement API", status:"completed" as const, output:"Implemented endpoint.", revisionCount:2, acceptanceCriteria:[] },
    { id:"s2", agentId:"tester", title:"Test API", status:"failed" as const, error:"Tests failed.", acceptanceCriteria:["All tests pass"] }
  ] };
  const reviews = [{ id:"q1", missionId:"strategy-1", taskId:"s1", agentId:"developer", score:55, verdict:"revise" as const, flags:["too_short"], summary:"Needs more detail.", createdAt:"2026-01-02T00:00:00.000Z" }];
  const result = buildStrategyReview(mission, [mission], reviews);
  assert.equal(result.outcome.failed,1);
  assert.equal(result.outcome.averageStructuralQuality,55);
  assert.ok(result.findings.some(x=>x.key==="task_failures"));
  assert.ok(result.findings.some(x=>x.key==="quality_below_target"));
  assert.ok(result.findings.some(x=>x.key==="rework"));
  assert.ok(result.findings.some(x=>x.key==="missing_acceptance_criteria"));
  assert.match(result.policy,/No agent prompts/);
});

test("strategy review API returns 404 for unknown missions", async () => {
  const response = await app.inject({method:"GET",url:"/api/missions/unknown-mission/strategy-review"});
  assert.equal(response.statusCode,404);
});

test("strategy lab compares four bounded offline allocation scenarios", () => {
  const agents = AGENTS.map(agent => ({...agent,status:"idle" as const}));
  const result = compareMissionStrategies("Build a secure API and test its authentication",agents,[],[]);
  assert.equal(result.strategies.length,4);
  assert.ok(result.strategies.some(x=>x.id==="balanced"));
  assert.ok(result.strategies.some(x=>x.id==="quality_first"));
  assert.ok(result.strategies.some(x=>x.id==="coverage_first"));
  assert.ok(result.strategies.some(x=>x.id==="availability_first"));
  for (const strategy of result.strategies) {
    assert.ok(strategy.selectedAgents.length>=3&&strategy.selectedAgents.length<=6);
    assert.equal(new Set(strategy.selectedAgents).size,strategy.selectedAgents.length);
    assert.ok(strategy.estimatedScore>=0&&strategy.estimatedScore<=100);
  }
  assert.equal(result.method,"offline_weighted_scenario");
  assert.match(result.interpretation,/not|A\/B|آزمایش/);
});

test("strategy lab API validates objective and returns comparison", async () => {
  const invalid = await app.inject({method:"GET",url:"/api/strategy-lab?objective=x"});
  assert.equal(invalid.statusCode,400);
  const valid = await app.inject({method:"GET",url:"/api/strategy-lab?objective=Build%20a%20secure%20API"});
  assert.equal(valid.statusCode,200);
  assert.equal(valid.json().strategies.length,4);
});

test("strategy versions can be drafted, activated and rolled back", async () => {
  const before=await app.inject({method:"GET",url:"/api/strategy-lab/versions"});
  assert.equal(before.statusCode,200);
  assert.ok(before.json().active);
  const created=await app.inject({method:"POST",url:"/api/strategy-lab/versions",payload:{key:"coverage_first",name:"Coverage trial"}});
  assert.equal(created.statusCode,201);
  const version=created.json().version;
  assert.equal(version.status,"draft");
  const activated=await app.inject({method:"POST",url:"/api/strategy-lab/versions/"+version.id+"/activate"});
  assert.equal(activated.statusCode,200);
  assert.equal(activated.json().version.status,"active");
  const rollback=await app.inject({method:"POST",url:"/api/strategy-lab/rollback"});
  assert.equal(rollback.statusCode,200);
  assert.equal(rollback.json().version.key,"balanced");
});

test("strategy version API rejects invalid strategy keys and names", async () => {
  const response=await app.inject({method:"POST",url:"/api/strategy-lab/versions",payload:{key:"magic",name:"x"}});
  assert.equal(response.statusCode,400);
});

test("new auto missions snapshot the active strategy version", async () => {
  const active=(await app.inject({method:"GET",url:"/api/strategy-lab/versions"})).json().active;
  const response=await app.inject({method:"POST",url:"/api/missions",payload:{objective:"Build a secure API and test authentication",selectionMode:"auto"}});
  assert.equal(response.statusCode,201);
  assert.equal(response.json().mission.strategyVersionId,active.id);
  assert.equal(response.json().allocation.strategyVersion.id,active.id);
});

test("A/B analysis refuses to name a winner before minimum sample size", () => {
  const experiment={id:"exp-1",name:"Control vs treatment",controlKey:"balanced" as const,treatmentKey:"quality_first" as const,status:"completed" as const,minSamplesPerArm:20,maxSamplesPerArm:100,createdAt:new Date().toISOString()};
  const runs=[{id:"r1",experimentId:"exp-1",missionId:"m1",arm:"control" as const,strategyKey:"balanced" as const,status:"completed" as const,durationMs:1000,completedTasks:1,failedTasks:0,averageStructuralQuality:80,estimatedTokens:200,actualCostUsd:null,createdAt:new Date().toISOString()},{id:"r2",experimentId:"exp-1",missionId:"m2",arm:"treatment" as const,strategyKey:"quality_first" as const,status:"failed" as const,durationMs:1200,completedTasks:0,failedTasks:1,averageStructuralQuality:40,estimatedTokens:100,actualCostUsd:null,createdAt:new Date().toISOString()}];
  const result=analyzeStrategyExperiment(experiment,runs);
  assert.equal(result.decision,"insufficient_data");
  assert.equal(result.winner,null);
});

test("A/B analysis identifies a winner only with sufficient separated confidence intervals", () => {
  const experiment={id:"exp-2",name:"Control vs treatment",controlKey:"balanced" as const,treatmentKey:"quality_first" as const,status:"completed" as const,minSamplesPerArm:20,maxSamplesPerArm:100,createdAt:new Date().toISOString()};
  const runs=[...Array.from({length:20},(_,i)=>({id:"c"+i,experimentId:"exp-2",missionId:"cm"+i,arm:"control" as const,strategyKey:"balanced" as const,status:"failed" as const,durationMs:1000,completedTasks:0,failedTasks:1,averageStructuralQuality:35,estimatedTokens:100,actualCostUsd:null,createdAt:new Date().toISOString()})),...Array.from({length:20},(_,i)=>({id:"t"+i,experimentId:"exp-2",missionId:"tm"+i,arm:"treatment" as const,strategyKey:"quality_first" as const,status:"completed" as const,durationMs:1000,completedTasks:1,failedTasks:0,averageStructuralQuality:90,estimatedTokens:100,actualCostUsd:null,createdAt:new Date().toISOString()}))];
  const result=analyzeStrategyExperiment(experiment,runs);
  assert.equal(result.decision,"winner");
  assert.equal(result.winner,"treatment");
});

test("controlled strategy experiment assigns auto missions to one of its two arms", async () => {
  const created=await app.inject({method:"POST",url:"/api/strategy-experiments",payload:{name:"API test experiment",controlKey:"balanced",treatmentKey:"quality_first",minSamplesPerArm:20,maxSamplesPerArm:40}});
  assert.equal(created.statusCode,201);
  const experiment=created.json().experiment;
  const started=await app.inject({method:"POST",url:"/api/strategy-experiments/"+experiment.id+"/start"});
  assert.equal(started.statusCode,200);
  const first=await app.inject({method:"POST",url:"/api/missions",payload:{objective:"Build secure API authentication",selectionMode:"auto"}});
  const second=await app.inject({method:"POST",url:"/api/missions",payload:{objective:"Build secure API authorization",selectionMode:"auto"}});
  assert.equal(first.statusCode,201);
  assert.equal(second.statusCode,201);
  for(const response of [first,second]){
    assert.equal(response.json().mission.strategyExperimentId,experiment.id);
    assert.ok(["control","treatment"].includes(response.json().mission.strategyExperimentArm));
    assert.ok(["balanced","quality_first"].includes(response.json().mission.strategyExperimentKey));
  }
  const paused=await app.inject({method:"POST",url:"/api/strategy-experiments/"+experiment.id+"/pause"});
  assert.equal(paused.statusCode,200);
});

test("strategy evolution defaults to recommendations and only activates a supported winner when guarded policy is enabled", async () => {
  const policy=await app.inject({method:"GET",url:"/api/strategy-evolution"});
  assert.equal(policy.statusCode,200);
  assert.equal(policy.json().policy,"recommend_only");
  const created=await app.inject({method:"POST",url:"/api/strategy-experiments",payload:{name:"Evolution guarded test",controlKey:"balanced",treatmentKey:"quality_first",minSamplesPerArm:20,maxSamplesPerArm:40}});
  assert.equal(created.statusCode,201);
  const exp=created.json().experiment;
  const storeAny=store as any;
  for(let i=0;i<20;i++){
    await storeAny.recordStrategyExperimentRun({experimentId:exp.id,missionId:"ev-c-"+i,arm:"control",strategyKey:"balanced",status:"failed",durationMs:1000,completedTasks:0,failedTasks:1,averageStructuralQuality:40,estimatedTokens:100,actualCostUsd:null});
    await storeAny.recordStrategyExperimentRun({experimentId:exp.id,missionId:"ev-t-"+i,arm:"treatment",strategyKey:"quality_first",status:"completed",durationMs:1100,completedTasks:1,failedTasks:0,averageStructuralQuality:85,estimatedTokens:100,actualCostUsd:null});
  }
  const recommend=await app.inject({method:"POST",url:"/api/strategy-evolution/evaluate/"+exp.id});
  assert.equal(recommend.statusCode,200);
  assert.equal(recommend.json().activated,false);
  assert.equal(recommend.json().proposal.status,"recommended");
  const activate=await app.inject({method:"POST",url:"/api/strategy-evolution/proposals/"+recommend.json().proposal.id+"/activate"});
  assert.equal(activate.statusCode,200);
  assert.equal(activate.json().proposal.status,"activated");
});

test("strategy evolution rejects experiments without a statistically supported winner", async () => {
  const created=await app.inject({method:"POST",url:"/api/strategy-experiments",payload:{name:"No winner test",controlKey:"balanced",treatmentKey:"coverage_first",minSamplesPerArm:20,maxSamplesPerArm:40}});
  const response=await app.inject({method:"POST",url:"/api/strategy-evolution/evaluate/"+created.json().experiment.id});
  assert.equal(response.statusCode,409);
});

test("guarded auto evolution activates only a winner that passes quality and latency guardrails", async () => {
  await app.inject({method:"POST",url:"/api/strategy-evolution/policy",payload:{policy:"guarded_auto"}});
  const created=await app.inject({method:"POST",url:"/api/strategy-experiments",payload:{name:"Guarded auto activation",controlKey:"balanced",treatmentKey:"availability_first",minSamplesPerArm:20,maxSamplesPerArm:40}});
  assert.equal(created.statusCode,201);
  const exp=created.json().experiment;
  const storeAny=store as any;
  for(let i=0;i<20;i++){
    await storeAny.recordStrategyExperimentRun({experimentId:exp.id,missionId:"ga-c-"+i,arm:"control",strategyKey:"balanced",status:"failed",durationMs:1000,completedTasks:0,failedTasks:1,averageStructuralQuality:40,estimatedTokens:100,actualCostUsd:null});
    await storeAny.recordStrategyExperimentRun({experimentId:exp.id,missionId:"ga-t-"+i,arm:"treatment",strategyKey:"availability_first",status:"completed",durationMs:1200,completedTasks:1,failedTasks:0,averageStructuralQuality:85,estimatedTokens:100,actualCostUsd:null});
  }
  const evaluated=await app.inject({method:"POST",url:"/api/strategy-evolution/evaluate/"+exp.id});
  assert.equal(evaluated.statusCode,200);
  assert.equal(evaluated.json().activated,true);
  assert.equal(evaluated.json().proposal.status,"auto_activated");
  await app.inject({method:"POST",url:"/api/strategy-evolution/policy",payload:{policy:"recommend_only"}});
});

test("agent intelligence keeps allocation neutral until six QA reviews establish a trend", () => {
  const missions:any[]=[];
  const reviews:any[]=[];
  const baseline=buildAgentIntelligence(missions,reviews);
  const developer=baseline.agents.find((x:any)=>x.agentId==="developer");
  assert.equal(developer.trend,"insufficient");
  assert.equal(developer.adaptiveAdjustment,0);
  for(let i=0;i<6;i++)reviews.push({id:"trend-"+i,missionId:"m-"+i,taskId:"t-"+i,agentId:"developer",score:i<3?90:40,verdict:"pass",flags:[],summary:"QA evidence",createdAt:new Date(Date.UTC(2026,0,6-i)).toISOString()});
  const result=buildAgentIntelligence(missions,reviews);
  const updated=result.agents.find((x:any)=>x.agentId==="developer");
  assert.equal(updated.trend,"improving");
  assert.equal(updated.adaptiveAdjustment,6);
  assert.equal(result.policy.maximumAdjustment,6);
});

test("agent intelligence reports declining QA trends and clamps their allocation penalty", () => {
  const reviews:any[]=[];
  for(let i=0;i<8;i++)reviews.push({id:"decline-"+i,missionId:"m-"+i,taskId:"t-"+i,agentId:"tester",score:i<3?5:100,verdict:"pass",flags:[],summary:"QA evidence",createdAt:new Date(Date.UTC(2026,0,8-i)).toISOString()});
  const result=buildAgentIntelligence([],reviews);
  const tester=result.agents.find((x:any)=>x.agentId==="tester");
  assert.equal(tester.trend,"declining");
  assert.equal(tester.adaptiveAdjustment,-6);
});

test("agent intelligence endpoint exposes all specialists and bounded policy", async () => {
  const response=await app.inject({method:"GET",url:"/api/agent-intelligence"});
  assert.equal(response.statusCode,200);
  assert.equal(response.json().agents.length,14);
  assert.equal(response.json().policy.maximumAdjustment,6);
});

test("agent development asks for evidence before labeling an untested skill as weak", () => {
  const result=buildAgentDevelopment([],[]);
  const developer=result.agents.find((x:any)=>x.agentId==="developer");
  assert.ok(developer);
  assert.ok(developer.skills.every((x:any)=>x.action==="collect_evidence"));
  assert.equal(result.mode,"recommendation_only");
  assert.equal(result.policy.automaticTraining,false);
});

test("agent development recommends targeted practice when task and QA evidence show a skill gap", () => {
  const tasks:any[]=[];
  const reviews:any[]=[];
  for(let i=0;i<3;i++){
    tasks.push({id:"debug-"+i,agentId:"developer",title:"Debug bug and fix error",status:i===2?"failed":"completed",taskBrief:"Debug bug in TypeScript backend and fix error"});
    reviews.push({id:"qa-debug-"+i,missionId:"dev-mission",taskId:"debug-"+i,agentId:"developer",score:5+i*5,verdict:"fail",flags:["low_quality"],summary:"Needs improvement",createdAt:new Date(Date.UTC(2026,1,3-i)).toISOString()});
  }
  const mission:any={id:"dev-mission",objective:"Fix backend bug",status:"completed",createdAt:"2026-02-01T00:00:00.000Z",updatedAt:"2026-02-01T00:00:00.000Z",tasks,executionMode:"mock"};
  const result=buildAgentDevelopment([mission],reviews);
  const developer=result.agents.find((x:any)=>x.agentId==="developer");
  const debugging=developer.skills.find((x:any)=>x.skillId==="debugging");
  assert.equal(debugging.action,"targeted_practice");
  assert.equal(debugging.priority,"high");
  assert.ok(debugging.validationCriteria.length>=3);
});

test("skill assessment requires repeated independent QA evidence across missions", () => {
  const missions:any[]=[];const reviews:any[]=[];
  for(let i=0;i<5;i++){const taskId="debug-assess-"+i;missions.push({id:"mission-assess-"+i,objective:"Debug API bug",status:"completed",createdAt:new Date(Date.UTC(2026,0,i+1)).toISOString(),updatedAt:new Date(Date.UTC(2026,0,i+1)).toISOString(),executionMode:"mock",tasks:[{id:taskId,agentId:"developer",title:"Debug bug and fix error",taskBrief:"Debug TypeScript backend bug",status:"completed"}]});reviews.push({id:"review-assess-"+i,missionId:"mission-assess-"+i,taskId,agentId:"developer",score:90,verdict:"pass",flags:[],summary:"Independent QA",createdAt:new Date(Date.UTC(2026,0,i+1)).toISOString()});}
  const result=buildAgentSkillAssessments(missions,reviews,"developer"),debugging=result.agents[0].skills.find((item:any)=>item.skillId==="debugging");
  assert.equal(debugging.status,"validated");assert.equal(debugging.reviewCount,5);assert.equal(debugging.missionCount,5);assert.equal(result.policy.automaticPromotion,false);
});
test("skill assessment does not validate inconsistent results", () => {
  const missions:any[]=[];const reviews:any[]=[];
  for(let i=0;i<3;i++){const taskId="debug-low-"+i;missions.push({id:"mission-low-"+i,objective:"Debug API bug",status:"completed",createdAt:"2026-01-01T00:00:00.000Z",updatedAt:"2026-01-01T00:00:00.000Z",executionMode:"mock",tasks:[{id:taskId,agentId:"developer",title:"Debug bug and fix error",taskBrief:"Debug TypeScript backend bug",status:"completed"}]});reviews.push({id:"review-low-"+i,missionId:"mission-low-"+i,taskId,agentId:"developer",score:i===0?95:20,verdict:i===0?"pass":"fail",flags:[],summary:"QA",createdAt:new Date(Date.UTC(2026,0,i+1)).toISOString()});}
  const result=buildAgentSkillAssessments(missions,reviews,"developer"),debugging=result.agents[0].skills.find((item:any)=>item.skillId==="debugging");
  assert.notEqual(debugging.status,"validated");assert.equal(debugging.status,"needs_review");
});
test("skill assessment endpoint exposes 14 specialists and validates filters", async () => {
  const all=await app.inject({method:"GET",url:"/api/agent-skill-assessments"});assert.equal(all.statusCode,200);assert.equal(all.json().agents.length,14);
  const one=await app.inject({method:"GET",url:"/api/agent-skill-assessments?agentId=developer"});assert.equal(one.statusCode,200);assert.equal(one.json().agents.length,1);
  const invalid=await app.inject({method:"GET",url:"/api/agent-skill-assessments?agentId=unknown!"});assert.equal(invalid.statusCode,400);
});
test("resource usage reserves mission token budget and records provider telemetry",async()=>{
  const missionId="00000000-0000-4000-8000-000000000037";
  const first=await store.reserveResourceUsage({missionId,taskId:"resource-task-1",agentId:"developer",provider:"mock",model:"test-model",estimatedTokens:70},100);
  assert.ok(first);assert.equal(first.status,"running");
  const blocked=await store.reserveResourceUsage({missionId,taskId:"resource-task-2",agentId:"tester",provider:"mock",model:"test-model",estimatedTokens:40},100);
  assert.equal(blocked,undefined);
  const completed=await store.finishResourceUsage(first.id,{status:"completed",estimatedTokens:24,promptTokens:12,completionTokens:8,totalTokens:20,latencyMs:45});
  assert.equal(completed?.totalTokens,20);
  assert.equal(completed?.costUsd,null);
  const allowed=await store.reserveResourceUsage({missionId,taskId:"resource-task-3",agentId:"tester",provider:"mock",model:"test-model",estimatedTokens:70},100);
  assert.ok(allowed);
});
test("resource analytics endpoint reports unknown cost as null",async()=>{
  const response=await app.inject({method:"GET",url:"/api/resources/overview"});
  assert.equal(response.statusCode,200);
  assert.ok(response.json().totals);
  assert.ok(Array.isArray(response.json().agents));
  const invalid=await app.inject({method:"GET",url:"/api/resources/overview?missionId=not-a-uuid"});
  assert.equal(invalid.statusCode,400);
});

test("skill promotion requires validated assessment evidence and human decision", async () => {
  const blocked=await app.inject({method:"POST",url:"/api/skill-promotions",payload:{agentId:"developer",skillId:"debugging",reason:"Attempt without enough evidence."}});
  assert.equal(blocked.statusCode,409);
  const created=await store.createSkillPromotion({agentId:"developer",skillId:"debugging",skillName:"Debugging",reason:"Repeated successful work with verified evidence.",evidence:{reviewCount:5,missionCount:3,averageQuality:90,passRate:100,scoreDeviation:4,confidence:"medium"}});
  assert.equal(created.status,"proposed");
  const approved=await store.decideSkillPromotion(created.id,"approve");
  assert.equal(approved?.status,"active");
  const rollback=await store.rollbackSkillPromotion(created.id);
  assert.equal(rollback?.status,"rolled_back");
  assert.equal(await store.rollbackSkillPromotion(created.id),undefined);
});
test("skill promotion routes validate decisions and expose history", async () => {
  const invalid=await app.inject({method:"PATCH",url:"/api/skill-promotions/not-real",payload:{decision:"maybe"}});
  assert.equal(invalid.statusCode,400);
  const missing=await app.inject({method:"POST",url:"/api/skill-promotions/not-real/rollback"});
  assert.equal(missing.statusCode,409);
  const list=await app.inject({method:"GET",url:"/api/skill-promotions?agentId=developer"});
  assert.equal(list.statusCode,200);
  assert.ok(Array.isArray(list.json().promotions));
});

test("agent practice endpoint creates a bounded mission only for a recommended skill", async () => {
  const response=await app.inject({method:"POST",url:"/api/agent-development/developer/practice",payload:{skillId:"debugging"}});
  assert.equal(response.statusCode,201);
  const body=response.json();
  assert.equal(body.practice.agentId,"developer");
  assert.equal(body.practice.skillId,"debugging");
  assert.equal(body.mission.tasks.length,2);
  assert.ok(body.mission.tasks.some((task:{agentId:string})=>task.agentId==="commander"));
  assert.ok(body.mission.tasks.some((task:{agentId:string})=>task.agentId==="developer"));
  assert.equal(body.mission.executionMode==="not_configured"||body.mission.executionMode==="mock"||body.mission.executionMode==="live",true);
  assert.match(body.message,/explicitly|explicit/i);
});

test("agent practice endpoint rejects unknown agents and skills", async () => {
  const unknownAgent=await app.inject({method:"POST",url:"/api/agent-development/not-an-agent/practice",payload:{skillId:"debugging"}});
  assert.equal(unknownAgent.statusCode,404);
  const unknownSkill=await app.inject({method:"POST",url:"/api/agent-development/developer/practice",payload:{skillId:"nonexistent-skill"}});
  assert.equal(unknownSkill.statusCode,404);
  const invalid=await app.inject({method:"POST",url:"/api/agent-development/developer/practice",payload:{skillId:"x"}});
  assert.equal(invalid.statusCode,400);
});

test("agent development endpoint validates and filters agent IDs", async () => {
  const all=await app.inject({method:"GET",url:"/api/agent-development"});
  assert.equal(all.statusCode,200);
  assert.equal(all.json().agents.length,14);
  const one=await app.inject({method:"GET",url:"/api/agent-development?agentId=developer"});
  assert.equal(one.statusCode,200);
  assert.equal(one.json().agents.length,1);
  const invalid=await app.inject({method:"GET",url:"/api/agent-development?agentId=unknown!"});
  assert.equal(invalid.statusCode,400);
});
