import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getWebResearchStatus, searchPublicWeb } from "../integrations/web-research.js";
import { store } from "../storage/memory-store.js";

const researchSchema = z.object({
  approvalId: z.string().uuid(),
  query: z.string().trim().min(3).max(400)
});

export async function registerResearchRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/research/status", async () => getWebResearchStatus());
  app.post("/api/research/search", async (request, reply) => {
    const parsed = researchSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid research request.", details: parsed.error.flatten() });
    const approval = await store.getToolApproval(parsed.data.approvalId);
    if (!approval || approval.toolId !== "web-research" || approval.status !== "approved") {
      return reply.code(403).send({ error: "A pending, rejected, expired, executed, or unrelated approval cannot authorize research." });
    }
    if (approval.payloadSummary.trim() !== parsed.data.query) {
      return reply.code(403).send({ error: "The approved query does not match this request. Request approval for the exact query." });
    }
    if (!getWebResearchStatus().configured) return reply.code(409).send({ error: "Web research is not configured. Set WEB_RESEARCH_API_KEY on the server." });
    const consumed = await store.consumeToolApproval(approval.id);
    if (!consumed) return reply.code(409).send({ error: "This approval was already consumed or changed. Create a new approval." });
    try {
      const result = await searchPublicWeb(parsed.data.query);
      return { ok: true, approvalId: approval.id, provider: "tavily", query: parsed.data.query, ...result };
    } catch {
      return reply.code(502).send({ error: "Research request failed. Check provider access, quota, and network connectivity. The approval was consumed to prevent accidental duplicate charges." });
    }
  });
}
