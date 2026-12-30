import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { store } from "../storage/memory-store.js";
import { buildPerformanceAnalytics } from "../analytics/performance.js";
import { buildAgentReputation } from "../analytics/reputation.js";
import { buildAgentSpecialization } from "../analytics/specialization.js";
import { buildKnowledgeGraph } from "../analytics/knowledge-graph.js";
import { buildStrategyReview } from "../analytics/strategy-advisor.js";
import { compareMissionStrategies } from "../analytics/strategy-experiments.js";
import { analyzeStrategyExperiment } from "../analytics/strategy-experiment-analysis.js";
import { buildAgentIntelligence } from "../analytics/agent-intelligence.js";
import { buildAgentDevelopment } from "../analytics/agent-development.js";
import { buildAgentSkillAssessments } from "../analytics/skill-assessment.js";
import { AGENTS } from "../agents/registry.js";
import { getLlmProvider } from "../providers/llm.js";
import { env } from "../config/env.js";

export async function registerAnalyticsRoutes(app: FastifyInstance): Promise<void> {


  app.get("/api/strategy-evolution",async()=>{
    const [policy,proposals,versions]=await Promise.all([store.getStrategyEvolutionPolicy(),store.listStrategyEvolutionProposals(),store.listStrategyVersions()]);
    return{policy,proposals,activeStrategy:versions.find(x=>x.status==="active")??null};
  });
  app.post("/api/strategy-evolution/policy",async(request,reply)=>{
    const parsed=z.object({policy:z.enum(["recommend_only","guarded_auto"])}).safeParse(request.body);
    if(!parsed.success)return reply.code(400).send({error:"Policy must be recommend_only or guarded_auto."});
    return{policy:await store.setStrategyEvolutionPolicy(parsed.data.policy),message:parsed.data.policy==="guarded_auto"?"Guarded auto-activation is enabled. It still requires a statistically supported experiment winner and quality/latency guardrails.":"Evolution will create recommendations but will not activate them automatically."};
  });
  app.post<{Params:{experimentId:string}}>("/api/strategy-evolution/evaluate/:experimentId",async(request,reply)=>{
    const experiment=await store.getStrategyExperiment(request.params.experimentId);if(!experiment)return reply.code(404).send({error:"Experiment not found."});
    const runs=await store.listStrategyExperimentRuns(experiment.id),analysis=analyzeStrategyExperiment(experiment,runs);
    if(!analysis.winner)return reply.code(409).send({error:"No statistically supported winner is available yet.",analysis});
    const existing=(await store.listStrategyEvolutionProposals()).find(x=>x.experimentId===experiment.id);if(existing)return{proposal:existing,analysis,message:"This experiment already has an evolution proposal."};
    const winner=analysis.winner==="control"?analysis.control:analysis.treatment,loser=analysis.winner==="control"?analysis.treatment:analysis.control;
    const qualityGuard=winner.averageStructuralQuality!==null&&loser.averageStructuralQuality!==null&&winner.averageStructuralQuality>=loser.averageStructuralQuality-5;
    const latencyGuard=winner.averageDurationMs!==null&&loser.averageDurationMs!==null&&winner.averageDurationMs<=loser.averageDurationMs*1.5;
    const policy=await store.getStrategyEvolutionPolicy(),guardPassed=qualityGuard&&latencyGuard;
    const versions=await store.listStrategyVersions(),previous=versions.find(x=>x.status==="active");
    const version=await store.createStrategyVersion({key:winner.strategyKey,name:"Evolution · "+experiment.name+" · "+winner.strategyKey});
    let status:"recommended"|"auto_activated"="recommended",reason=analysis.reason+" ";
    reason+=guardPassed?"Quality and latency guardrails passed.":"Automatic activation blocked: quality evidence must be present and no more than 5 points below control, and average duration must not exceed 1.5× the other arm.";
    const proposal=await store.createStrategyEvolutionProposal({experimentId:experiment.id,strategyVersionId:version.id,recommendedKey:winner.strategyKey,...(previous?{previousStrategyVersionId:previous.id}:{}),status,reason,evidence:{winnerArm:analysis.winner,controlSamples:analysis.control.samples,treatmentSamples:analysis.treatment.samples,controlSuccessRate:analysis.control.successRate,treatmentSuccessRate:analysis.treatment.successRate,controlAverageQuality:analysis.control.averageStructuralQuality,treatmentAverageQuality:analysis.treatment.averageStructuralQuality,controlAverageDurationMs:analysis.control.averageDurationMs,treatmentAverageDurationMs:analysis.treatment.averageDurationMs,decision:analysis.decision}});
    if(policy==="guarded_auto"&&guardPassed){await store.activateStrategyVersion(version.id);await store.updateStrategyEvolutionProposal(proposal.id,{status:"auto_activated",resolvedAt:new Date().toISOString()});status="auto_activated";}
    return{proposal:await store.getStrategyEvolutionProposal(proposal.id),analysis,autoActivationEligible:guardPassed,activated:status==="auto_activated"};
  });
  app.post<{Params:{id:string}}>("/api/strategy-evolution/proposals/:id/activate",async(request,reply)=>{
    const proposal=await store.getStrategyEvolutionProposal(request.params.id);if(!proposal)return reply.code(404).send({error:"Proposal not found."});
    if(proposal.status!=="recommended")return reply.code(409).send({error:"Only pending recommendations can be manually activated."});
    const version=await store.activateStrategyVersion(proposal.strategyVersionId);if(!version)return reply.code(404).send({error:"Proposed strategy version no longer exists."});
    await store.updateStrategyEvolutionProposal(proposal.id,{status:"activated",resolvedAt:new Date().toISOString()});
    return{proposal:await store.getStrategyEvolutionProposal(proposal.id),version,message:"Strategy activated for new auto-allocation missions. Existing missions are unchanged."};
  });
  app.post<{Params:{id:string}}>("/api/strategy-evolution/proposals/:id/reject",async(request,reply)=>{
    const proposal=await store.getStrategyEvolutionProposal(request.params.id);if(!proposal)return reply.code(404).send({error:"Proposal not found."});
    if(proposal.status!=="recommended")return reply.code(409).send({error:"Only pending recommendations can be rejected."});
    await store.updateStrategyEvolutionProposal(proposal.id,{status:"rejected",resolvedAt:new Date().toISOString()});
    return{proposal:await store.getStrategyEvolutionProposal(proposal.id)};
  });

  app.get("/api/strategy-lab/versions", async () => {
    const [versions,runs]=await Promise.all([store.listStrategyVersions(),store.listStrategyRuns()]);
    const performance=versions.map(version=>{
      const sample=runs.filter(run=>run.strategyVersionId===version.id);
      const completed=sample.filter(run=>run.status==="completed").length;
      const measured=sample.filter(run=>run.averageStructuralQuality!==null);
      return {strategyVersionId:version.id,samples:sample.length,successRate:sample.length?Math.round(completed/sample.length*100):null,averageDurationMs:sample.length?Math.round(sample.reduce((n,x)=>n+x.durationMs,0)/sample.length):null,averageStructuralQuality:measured.length?Math.round(measured.reduce((n,x)=>n+(x.averageStructuralQuality??0),0)/measured.length):null,estimatedTokens:sample.reduce((n,x)=>n+x.estimatedTokens,0),actualCostUsd:sample.length&&sample.every(x=>x.actualCostUsd!==null)?sample.reduce((n,x)=>n+(x.actualCostUsd??0),0):null};
    });
    return {versions,active:versions.find(x=>x.status==="active")??null,runs,performance};
  });
  app.post("/api/strategy-lab/versions", async (request,reply) => {
    const parsed=z.object({key:z.enum(["balanced","quality_first","coverage_first","availability_first"]),name:z.string().trim().min(3).max(80)}).safeParse(request.body);
    if(!parsed.success)return reply.code(400).send({error:"Invalid strategy version",details:parsed.error.flatten()});
    return reply.code(201).send({version:await store.createStrategyVersion(parsed.data)});
  });
  app.post<{Params:{id:string}}>("/api/strategy-lab/versions/:id/activate",async(request,reply)=>{
    const version=await store.activateStrategyVersion(request.params.id);
    if(!version)return reply.code(404).send({error:"Strategy version not found"});
    return {version,message:"Strategy activated for newly created auto-allocation missions. Existing missions are unchanged."};
  });
  app.post("/api/strategy-lab/rollback",async(_request,reply)=>{
    const versions=await store.listStrategyVersions();
    const active=versions.find(x=>x.status==="active");
    const previous=versions.filter(x=>x.id!==active?.id&&x.activatedAt).sort((a,b)=>Date.parse(b.activatedAt??"")-Date.parse(a.activatedAt??""))[0];
    if(!previous)return reply.code(409).send({error:"No previously activated strategy version is available to roll back to."});
    const version=await store.activateStrategyVersion(previous.id);
    return {version,rolledBackFrom:active?.id??null};
  });


  app.get("/api/strategy-experiments",async()=>({experiments:await store.listStrategyExperiments()}));
  app.post("/api/strategy-experiments",async(request,reply)=>{
    const schema=z.object({name:z.string().trim().min(3).max(100),controlKey:z.enum(["balanced","quality_first","coverage_first","availability_first"]),treatmentKey:z.enum(["balanced","quality_first","coverage_first","availability_first"]),minSamplesPerArm:z.number().int().min(20).max(200).default(20),maxSamplesPerArm:z.number().int().min(20).max(1000).default(100)}).refine(x=>x.controlKey!==x.treatmentKey,{message:"Control and treatment strategies must be different."}).refine(x=>x.maxSamplesPerArm>=x.minSamplesPerArm,{message:"Maximum samples must be at least the minimum."});
    const parsed=schema.safeParse(request.body);if(!parsed.success)return reply.code(400).send({error:"Invalid experiment configuration",details:parsed.error.flatten()});
    const running=await store.getActiveStrategyExperiment();if(running)return reply.code(409).send({error:"Only one strategy experiment can run at a time.",activeExperimentId:running.id});
    const experiment=await store.createStrategyExperiment(parsed.data);return reply.code(201).send({experiment});
  });
  app.post<{Params:{id:string}}>("/api/strategy-experiments/:id/start",async(request,reply)=>{
    const experiment=await store.getStrategyExperiment(request.params.id);if(!experiment)return reply.code(404).send({error:"Experiment not found."});
    if(experiment.status==="completed")return reply.code(409).send({error:"Completed experiments cannot be restarted."});
    const running=await store.getActiveStrategyExperiment();if(running&&running.id!==experiment.id)return reply.code(409).send({error:"Another experiment is already running.",activeExperimentId:running.id});
    const updated=await store.updateStrategyExperiment(experiment.id,{status:"running",...(!experiment.startedAt?{startedAt:new Date().toISOString()}:{})});return{experiment:updated,message:"New auto-allocation missions will be randomly assigned to one of the two strategy arms."};
  });
  app.post<{Params:{id:string}}>("/api/strategy-experiments/:id/pause",async(request,reply)=>{
    const experiment=await store.getStrategyExperiment(request.params.id);if(!experiment)return reply.code(404).send({error:"Experiment not found."});
    if(experiment.status!=="running")return reply.code(409).send({error:"Only a running experiment can be paused."});
    const updated=await store.updateStrategyExperiment(experiment.id,{status:"paused"});return{experiment:updated};
  });
  app.get<{Params:{id:string}}>("/api/strategy-experiments/:id/analysis",async(request,reply)=>{
    const experiment=await store.getStrategyExperiment(request.params.id);if(!experiment)return reply.code(404).send({error:"Experiment not found."});
    const runs=await store.listStrategyExperimentRuns(experiment.id);return analyzeStrategyExperiment(experiment,runs);
  });

  app.get("/api/strategy-lab", async (request, reply) => {
    const parsed = z.object({objective:z.string().trim().min(8).max(2000)}).safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({error:"Provide an objective between 8 and 2000 characters.",details:parsed.error.flatten()});
    const [agents,missions,reviews] = await Promise.all([store.listAgents(),store.listMissions(),store.listQualityReviews()]);
    return compareMissionStrategies(parsed.data.objective,agents,missions,reviews);
  });

  app.get<{Params:{missionId:string}}>("/api/missions/:missionId/strategy-review", async (request, reply) => {
    const [mission, history, reviews] = await Promise.all([store.getMission(request.params.missionId), store.listMissions(), store.listQualityReviews()]);
    if (!mission) return reply.code(404).send({error:"Mission not found."});
    return buildStrategyReview(mission, history, reviews);
  });

  app.get("/api/agent-development",async(request,reply)=>{
    const query=request.query as {agentId?:string};
    if(query.agentId&&!/^[a-z0-9-]{2,64}$/.test(query.agentId))return reply.code(400).send({error:"Invalid agentId."});
    const [missions,reviews,lessons]=await Promise.all([store.listMissions(),store.listQualityReviews(),store.listAgentLessons()]);
    const result=buildAgentDevelopment(missions,reviews,lessons,query.agentId);
    if(query.agentId&&!result.agents.length)return reply.code(404).send({error:"Agent not found."});
    return result;
  });

  app.post<{Params:{agentId:string}}>("/api/agent-development/:agentId/practice",async(request,reply)=>{
    const schema=z.object({skillId:z.string().trim().min(2).max(80)});
    const parsed=schema.safeParse(request.body);
    if(!parsed.success)return reply.code(400).send({error:"Provide a valid skillId.",details:parsed.error.flatten()});
    const agent=AGENTS.find(item=>item.id===request.params.agentId&&item.id!=="commander");
    if(!agent)return reply.code(404).send({error:"Specialist agent not found."});
    const [missions,reviews,lessons]=await Promise.all([store.listMissions(),store.listQualityReviews(),store.listAgentLessons()]);
    const development=buildAgentDevelopment(missions,reviews,lessons,agent.id);
    const profile=development.agents[0];
    const skill=profile?.skills.find(item=>item.skillId===parsed.data.skillId);
    if(!skill)return reply.code(404).send({error:"Skill not found for this agent."});
    if(skill.action==="maintain")return reply.code(409).send({error:"This skill currently has no evidence-based practice gap.",skill});
    const objective="Skill practice ["+skill.skillId+"] for "+agent.title+": "+skill.practiceObjective;
    const provider=getLlmProvider();
    const executionMode=provider?(process.env.LLM_PROVIDER==="mock"?"mock":"live"):"not_configured";
    const taskPlans=[
      {agentId:"commander",title:"Training supervisor review",brief:"Supervise a bounded skill-development exercise for "+agent.title+". Review the specialist deliverable against the stated validation criteria and distinguish verified strengths from remaining gaps.",acceptanceCriteria:["The exercise scope stays limited to the selected skill.","The final review references the supplied validation criteria.","No unsupported skill promotion is claimed."],dependsOn:[]},
      {agentId:agent.id,title:"Practice: "+skill.skillName,brief:skill.exercise+"\n\nPractice objective: "+skill.practiceObjective+"\n\nValidation criteria:\n"+skill.validationCriteria.map((item,index)=>(index+1)+". "+item).join("\n"),acceptanceCriteria:skill.validationCriteria,dependsOn:[]}
    ];
    const mission=await store.createMission(objective,["commander",agent.id],executionMode,{
      commander:{score:100,reason:"Independent training supervision and validation."},
      [agent.id]:{score:100,reason:"Explicitly selected for targeted practice in "+skill.skillName+"."}
    },taskPlans);
    await store.addEvent(mission.id,{type:"mission.created",message:"Targeted skill-practice mission created for "+agent.id+" / "+skill.skillId+". Execution requires an explicitly configured provider and a separate run request."});
    return reply.code(201).send({mission,practice:{agentId:agent.id,skillId:skill.skillId,skillName:skill.skillName,priority:skill.priority,proficiency:skill.proficiency,evidenceCount:skill.evidenceCount,validationCriteria:skill.validationCriteria},canRun:Boolean(provider),message:provider?"Practice mission created. Start it explicitly with POST /api/missions/:id/run.":"Practice mission saved. Configure an LLM provider before you explicitly run it; no training was executed automatically."});
  });

  app.get("/api/skill-promotions",async(request,reply)=>{
    const query=request.query as {agentId?:string};
    if(query.agentId&&!AGENTS.some(agent=>agent.id===query.agentId&&agent.id!=="commander"))return reply.code(400).send({error:"Invalid specialist agentId."});
    return{promotions:await store.listSkillPromotions(query.agentId)};
  });
  app.post("/api/skill-promotions",async(request,reply)=>{
    const parsed=z.object({agentId:z.string().min(2).max(40),skillId:z.string().min(2).max(80),reason:z.string().trim().min(8).max(500)}).safeParse(request.body);
    if(!parsed.success)return reply.code(400).send({error:"Provide a valid agentId, skillId and promotion reason.",details:parsed.error.flatten()});
    const {agentId,skillId,reason}=parsed.data;if(!AGENTS.some(agent=>agent.id===agentId&&agent.id!=="commander"))return reply.code(404).send({error:"Specialist agent not found."});
    const [missions,reviews]=await Promise.all([store.listMissions(),store.listQualityReviews()]);
    const skill=buildAgentSkillAssessments(missions,reviews,agentId).agents[0]?.skills.find(item=>item.skillId===skillId);
    if(!skill)return reply.code(404).send({error:"Skill not found for this specialist."});
    if(skill.status!=="validated"||skill.averageQuality===null||skill.passRate===null||skill.scoreDeviation===null)return reply.code(409).send({error:"Skill is not currently validated. Promotion proposal blocked.",assessment:skill});
    const promotion=await store.createSkillPromotion({agentId,skillId,skillName:skill.skillName,reason,evidence:{reviewCount:skill.reviewCount,missionCount:skill.missionCount,averageQuality:skill.averageQuality,passRate:skill.passRate,scoreDeviation:skill.scoreDeviation,confidence:skill.confidence}});
    return reply.code(201).send({promotion,message:"Promotion proposal recorded. It remains pending until explicitly approved."});
  });
  app.patch<{Params:{id:string}}>("/api/skill-promotions/:id",async(request,reply)=>{
    const parsed=z.object({decision:z.enum(["approve","reject"])}).safeParse(request.body);if(!parsed.success)return reply.code(400).send({error:"Decision must be approve or reject."});
    const existing=await store.getSkillPromotion(request.params.id);if(!existing)return reply.code(404).send({error:"Promotion proposal not found."});if(existing.status!=="proposed")return reply.code(409).send({error:"Only pending promotion proposals can be decided."});
    if(parsed.data.decision==="approve"){const [missions,reviews]=await Promise.all([store.listMissions(),store.listQualityReviews()]);const current=buildAgentSkillAssessments(missions,reviews,existing.agentId).agents[0]?.skills.find(item=>item.skillId===existing.skillId);if(current?.status!=="validated")return reply.code(409).send({error:"The skill no longer meets validation thresholds. Approval blocked.",assessment:current??null});}
    const promotion=await store.decideSkillPromotion(existing.id,parsed.data.decision);if(!promotion)return reply.code(409).send({error:"Promotion proposal was already resolved."});
    return{promotion,message:parsed.data.decision==="approve"?"Skill promotion approved and activated.":"Skill promotion rejected and retained in history."};
  });
  app.post<{Params:{id:string}}>("/api/skill-promotions/:id/rollback",async(request,reply)=>{
    const promotion=await store.rollbackSkillPromotion(request.params.id);if(!promotion)return reply.code(409).send({error:"Only an active promotion can be rolled back."});
    return{promotion,message:"Promotion rolled back. The previous active promotion, if any, has been restored."};
  });

  app.get("/api/agent-skill-assessments",async(request,reply)=>{
    const query=request.query as {agentId?:string};
    if(query.agentId&&!/^[a-z][a-z0-9-]{1,39}$/.test(query.agentId))return reply.code(400).send({error:"Invalid agentId."});
    if(query.agentId&&!AGENTS.some(agent=>agent.id===query.agentId&&agent.id!=="commander"))return reply.code(404).send({error:"Specialist agent not found."});
    const [missions,reviews]=await Promise.all([store.listMissions(),store.listQualityReviews()]);
    return buildAgentSkillAssessments(missions,reviews,query.agentId);
  });

  app.get("/api/agent-intelligence",async(request)=>{
    const query=request.query as {objective?:string};
    const objective=(query.objective??"").slice(0,1000);
    const [missions,reviews,lessons]=await Promise.all([store.listMissions(),store.listQualityReviews(),store.listAgentLessons()]);
    return buildAgentIntelligence(missions,reviews,lessons,objective);
  });

  app.get("/api/analytics/agents", async () => {
    const [missions, reviews] = await Promise.all([store.listMissions(), store.listQualityReviews()]);
    const result = buildPerformanceAnalytics(missions, reviews);
    return { generatedAt: result.generatedAt, agents: result.agents };
  });
  app.get("/api/reputation/agents", async () => {
    const [missions, reviews] = await Promise.all([store.listMissions(), store.listQualityReviews()]);
    return buildAgentReputation(missions, reviews);
  });
  app.get("/api/specialization/agents", async () => {
    const [missions, reviews] = await Promise.all([store.listMissions(), store.listQualityReviews()]);
    return buildAgentSpecialization(missions, reviews);
  });
  app.get("/api/knowledge-graph", async (request, reply) => {
    const query = request.query as { limit?: string };
    const limit = Number(query.limit ?? 160);
    if (!Number.isInteger(limit) || limit < 1 || limit > 300) return reply.code(400).send({ error: "limit must be an integer between 1 and 300." });
    const [missions, reviews] = await Promise.all([store.listMissions(), store.listQualityReviews()]);
    return buildKnowledgeGraph(missions, reviews, limit);
  });
  app.get("/api/resources/overview",async(request,reply)=>{
    const query=request.query as {missionId?:string};
    if(query.missionId&&!z.string().uuid().safeParse(query.missionId).success)return reply.code(400).send({error:"missionId must be a UUID."});
    const records=await store.listResourceUsage(query.missionId);
    const summarize=(items:typeof records)=>{
      const costs=items.filter(x=>x.costUsd!==null).map(x=>x.costUsd as number);
      const latencies=items.filter(x=>x.latencyMs!==null).map(x=>x.latencyMs as number);
      return{calls:items.length,completed:items.filter(x=>x.status==="completed").length,failed:items.filter(x=>x.status==="failed").length,running:items.filter(x=>x.status==="running").length,estimatedTokens:items.reduce((sum,x)=>sum+x.estimatedTokens,0),providerReportedTokens:items.reduce((sum,x)=>sum+(x.totalTokens??0),0),costReportedCalls:costs.length,actualCostUsd:costs.length?Number(costs.reduce((sum,x)=>sum+x,0).toFixed(8)):null,averageLatencyMs:latencies.length?Math.round(latencies.reduce((sum,x)=>sum+x,0)/latencies.length):null};
    };
    const agentIds=[...new Set(records.map(x=>x.agentId))];
    return{generatedAt:new Date().toISOString(),budget:{maxEstimatedTokensPerMission:env.RESOURCE_MAX_MISSION_ESTIMATED_TOKENS,enabled:env.RESOURCE_MAX_MISSION_ESTIMATED_TOKENS>0},totals:summarize(records),agents:agentIds.map(agentId=>({agentId,...summarize(records.filter(x=>x.agentId===agentId))})).sort((a,b)=>b.estimatedTokens-a.estimatedTokens),recent:records.slice(0,30)};
  });

  app.get("/api/analytics/overview", async () => {
    const [missions, reviews] = await Promise.all([store.listMissions(), store.listQualityReviews()]);
    return buildPerformanceAnalytics(missions, reviews).overview;
  });
}
