import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { assessReport } from "../quality/assessor.js";
import { store } from "../storage/memory-store.js";

const paramsSchema = z.object({ missionId: z.string().uuid() });
export async function registerQualityRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { missionId?: string } }>("/api/quality/reviews", async (request, reply) => {
    const missionId = request.query.missionId;
    if (missionId && !z.string().uuid().safeParse(missionId).success) return reply.code(400).send({ error: "Invalid missionId" });
    return { reviews: await store.listQualityReviews(missionId) };
  });
  app.post<{ Params: { missionId: string } }>("/api/quality/review/:missionId", async (request, reply) => {
    const parsed = paramsSchema.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid missionId" });
    const mission = await store.getMission(parsed.data.missionId);
    if (!mission) return reply.code(404).send({ error: "Mission not found" });
    const reviews = [];
    for (const task of mission.tasks.filter(item => item.agentId !== "commander" && item.status === "completed" && item.output)) {
      const assessment = assessReport(task.output ?? "");
      reviews.push(await store.createQualityReview({
        missionId: mission.id, taskId: task.id, agentId: task.agentId,
        score: assessment.score, verdict: assessment.verdict, flags: assessment.flags, summary: assessment.summary
      }));
    }
    return reply.code(201).send({ missionId: mission.id, reviewed: reviews.length, reviews, method: "deterministic-structural-checks" });
  });
}
