import "dotenv/config";
import Fastify from "fastify";
import { env, hasLiveProvider, isMockProvider } from "./config/env.js";
import { registerAgentRoutes } from "./routes/agents.js";
import { registerMissionRoutes } from "./routes/missions.js";

const app = Fastify({ logger: true, bodyLimit: 1_048_576 });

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

await registerAgentRoutes(app);
await registerMissionRoutes(app);

app.setErrorHandler((error, _request, reply) => {
  app.log.error(error);
  reply.code(500).send({ error: "Internal server error" });
});

try {
  await app.listen({ host: env.HOST, port: env.PORT });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
