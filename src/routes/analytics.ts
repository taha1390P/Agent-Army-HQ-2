import type { FastifyInstance } from "fastify";
import { store } from "../storage/memory-store.js";
import { buildPerformanceAnalytics } from "../analytics/performance.js";
import { buildAgentReputation } from "../analytics/reputation.js";
import { buildAgentSpecialization } from "../analytics/specialization.js";

export async function registerAnalyticsRoutes(app: FastifyInstance): Promise<void> {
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
  app.get("/api/analytics/overview", async () => {
    const [missions, reviews] = await Promise.all([store.listMissions(), store.listQualityReviews()]);
    return buildPerformanceAnalytics(missions, reviews).overview;
  });
}
