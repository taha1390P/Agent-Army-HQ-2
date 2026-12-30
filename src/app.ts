import Fastify from "fastify";
import { env, hasLiveProvider, isMockProvider } from "./config/env.js";
import { registerAgentRoutes } from "./routes/agents.js";
import { registerMissionRoutes } from "./routes/missions.js";

export function buildApp() {
  const app = Fastify({ logger: false, bodyLimit: 1_048_576 });
  app.get("/health", async () => ({
    status: "ok",
    service: "agent-army-hq",
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString()
  }));
  app.get("/api/system/status", async () => ({
    service: "Agent Army HQ",
    version: "0.1.0",
    registeredAgents: 15,
    provider: hasLiveProvider ? "openai-compatible" : isMockProvider ? "mock" : "not-configured",
    persistence: "in-memory",
    externalActionsEnabled: false
  }));
  app.register(async (instance) => {
    await registerAgentRoutes(instance);
    await registerMissionRoutes(instance);
  });
  app.setErrorHandler((error, _request, reply) => {
    app.log.error(error);
    reply.code(500).send({ error: "Internal server error" });
  });
  return app;
}
