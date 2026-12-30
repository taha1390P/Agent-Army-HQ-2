import type { FastifyInstance } from "fastify";
import { store } from "../storage/memory-store.js";

export async function registerAgentRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/agents", async () => ({ agents: store.listAgents(), total: store.listAgents().length }));
}
