import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getVideoGenerationStatus, generateVideo } from "../integrations/video-generation.js";
import { store } from "../storage/memory-store.js";

const schema = z.object({
  approvalId: z.string().uuid(),
  prompt: z.string().trim().min(10).max(1800)
});

export async function registerVideoRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/videos/status", async () => getVideoGenerationStatus());
  app.post("/api/videos/generate", async (request, reply) => {
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid video generation request.", details: parsed.error.flatten() });
    const approval = await store.getToolApproval(parsed.data.approvalId);
    if (!approval || approval.toolId !== "video-generation" || approval.status !== "approved") {
      return reply.code(403).send({ error: "A valid approved video-generation permission is required." });
    }
    if (approval.payloadSummary.trim() !== parsed.data.prompt) {
      return reply.code(403).send({ error: "Approved prompt does not match this request." });
    }
    if (!getVideoGenerationStatus().configured) {
      return reply.code(409).send({ error: "Video generation is not configured. Set REPLICATE_API_TOKEN on the server." });
    }
    const consumed = await store.consumeToolApproval(approval.id);
    if (!consumed) return reply.code(409).send({ error: "Approval already consumed. Create a new approval." });
    try {
      return { ok: true, approvalId: approval.id, prompt: parsed.data.prompt, ...await generateVideo(parsed.data.prompt) };
    } catch {
      return reply.code(502).send({ error: "Video generation failed. Check provider access, model availability, quota, and network connectivity. Approval was consumed to prevent duplicate charges." });
    }
  });
}
