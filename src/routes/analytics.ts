import type { FastifyInstance } from "fastify";
import { store } from "../storage/memory-store.js";
import { buildPerformanceAnalytics } from "../analytics/performance.js";
import { buildAgentReputation } from "../analytics/reputation.js";
import { buildAgentSpecialization } from "../analytics/specialization.js";
import { buildKnowledgeGraph } from "../analytics/knowledge-graph.js";
import { buildStrategyReview } from "../analytics/strategy-advisor.js";

export async function registerAnalyticsRoutes(app: FastifyInstance): Promise<void> {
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
