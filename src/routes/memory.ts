import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AGENTS } from "../agents/registry.js";
import { store } from "../storage/memory-store.js";
import { retrieveKnowledge } from "../analytics/semantic-retrieval.js";

const saveSchema = z.object({
  scope: z.enum(["agent", "shared"]),
  scopeId: z.string().trim().min(1).max(80),
  key: z.string().trim().min(1).max(160),
  content: z.string().trim().min(1).max(8000),
  importance: z.number().int().min(1).max(5).default(3)
});

export async function registerMemoryRoutes(app: FastifyInstance): Promise<void> {
  app.post("/api/memory/search", async (request, reply) => {
    const parsed = z.object({ query: z.string().trim().min(2).max(1000), agentId: z.string().optional(), limit: z.number().int().min(1).max(20).default(8) }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid retrieval query.", details: parsed.error.flatten() });
    if(request.securityActor?.role==="agent"&&parsed.data.agentId&&parsed.data.agentId!==request.securityActor.id)return reply.code(403).send({error:"Agent credentials may search only their own private memory and shared knowledge."});
    if (parsed.data.agentId && !AGENTS.some(agent => agent.id === parsed.data.agentId)) return reply.code(400).send({ error: "Unknown agentId." });
    const [shared, personal, missions] = await Promise.all([store.listMemories("shared", "shared", 100), parsed.data.agentId ? store.listMemories("agent", parsed.data.agentId, 100) : Promise.resolve([]), store.listMissions()]);
    const visibleMissions=request.securityActor?.role==="agent"?[]:missions;
    return retrieveKnowledge(parsed.data.query, [...shared, ...personal], visibleMissions, parsed.data.limit);
  });
  app.get<{ Querystring: { scope?: "agent" | "shared"; scopeId?: string; limit?: string } }>("/api/memory", async (request, reply) => {
    const { scope, scopeId } = request.query;
    if(request.securityActor?.role==="agent"&& !((scope==="shared"&&(!scopeId||scopeId==="shared"))||(scope==="agent"&&scopeId===request.securityActor.id)))return reply.code(403).send({error:"Agent credentials may read shared memory and their own private memory only."});
    if (scope === "agent" && scopeId && !AGENTS.some((agent) => agent.id === scopeId)) {
      return reply.code(400).send({ error: "Unknown agent scopeId." });
    }
    if (scope === "shared" && scopeId && scopeId !== "shared") {
      return reply.code(400).send({ error: "Shared memory scopeId must be 'shared'." });
    }
    const limit = Math.min(100, Math.max(1, Number(request.query.limit) || 50));
    return { memories: await store.listMemories(scope, scopeId, limit) };
  });

  app.post("/api/memory", async (request, reply) => {
    const parsed = saveSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid memory payload", details: parsed.error.flatten() });
    const input = parsed.data;
    if(request.securityActor?.role==="agent"&&(input.scope!=="agent"||input.scopeId!==request.securityActor.id))return reply.code(403).send({error:"Agent credentials may write only to their own private memory. Shared memory writes require an administrator."});
    if (input.scope === "agent" && !AGENTS.some((agent) => agent.id === input.scopeId)) {
      return reply.code(400).send({ error: "Unknown agent scopeId." });
    }
    if (input.scope === "shared" && input.scopeId !== "shared") {
      return reply.code(400).send({ error: "Shared memory scopeId must be 'shared'." });
    }
    const memory = await store.saveMemory(input);
    return reply.code(201).send({ memory });
  });
}
