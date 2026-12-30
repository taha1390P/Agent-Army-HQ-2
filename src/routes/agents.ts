import type { FastifyInstance } from "fastify";
import { store } from "../storage/memory-store.js";

export async function registerAgentRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/agents", async () => {
    const agents = await store.listAgents();
    return { agents, total: agents.length };
  });
}
