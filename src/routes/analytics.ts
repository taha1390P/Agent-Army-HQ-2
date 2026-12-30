import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { store } from "../storage/memory-store.js";
import { buildPerformanceAnalytics } from "../analytics/performance.js";
import { buildAgentReputation } from "../analytics/reputation.js";
import { buildAgentSpecialization } from "../analytics/specialization.js";
import { buildKnowledgeGraph } from "../analytics/knowledge-graph.js";
import { buildStrategyReview } from "../analytics/strategy-advisor.js";
import { compareMissionStrategies } from "../analytics/strategy-experiments.js";

export async function registerAnalyticsRoutes(app: FastifyInstance): Promise<void> {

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
  app.get("/api/analytics/overview", async () => {
    const [missions, reviews] = await Promise.all([store.listMissions(), store.listQualityReviews()]);
    return buildPerformanceAnalytics(missions, reviews).overview;
  });
}
