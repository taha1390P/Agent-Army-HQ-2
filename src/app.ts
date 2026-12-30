import Fastify from "fastify";
import { readFile } from "node:fs/promises";
import { env, hasLiveProvider, isMockProvider } from "./config/env.js";
import { registerAgentRoutes } from "./routes/agents.js";
import { registerMissionRoutes } from "./routes/missions.js";
import { registerMemoryRoutes } from "./routes/memory.js";
import { registerToolRoutes } from "./routes/tools.js";
import { registerResearchRoutes } from "./routes/research.js";
import { registerImageRoutes } from "./routes/images.js";
import { registerVideoRoutes } from "./routes/videos.js";
import { registerCollaborationRoutes } from "./routes/collaboration.js";
import { registerQualityRoutes } from "./routes/quality.js";
import { registerAnalyticsRoutes } from "./routes/analytics.js";
import { registerLessonRoutes } from "./routes/lessons.js";
import { getProviderStatus, testProviderConnection } from "./providers/llm.js";
import { store } from "./storage/memory-store.js";
import type { SecurityActor } from "./domain/types.js";
import { authenticateApiToken, canAccessPath, withinRateLimit } from "./security/access-control.js";
import { registerSecurityRoutes } from "./routes/security.js";
import { registerOperationsRoutes } from "./routes/operations.js";

declare module "fastify" { interface FastifyRequest { securityActor: SecurityActor | null; } }

export async function buildApp() {
  await store.initialize();
  if (env.NODE_ENV === "production" && !env.API_AUTH_TOKEN) throw new Error("API_AUTH_TOKEN must be configured in production.");
  const app = Fastify({ logger: true, bodyLimit: 1_048_576 });
  app.decorateRequest("securityActor", null);
  app.addHook("onRequest", async (request, reply) => {
    if (!request.url.startsWith("/api/")) return;
    if (!withinRateLimit(request.ip)) return reply.code(429).send({error:"API rate limit exceeded. Retry after the current 60-second window."});
    const supplied=request.headers.authorization?.replace(/^Bearer\s+/i,"")??"";
    const actor=authenticateApiToken(supplied);
    if(!actor)return reply.code(401).send({error:"Unauthorized"});
    request.securityActor=actor;
    if(!canAccessPath(actor,request.method,request.url))return reply.code(403).send({error:"Forbidden: this API credential does not have permission for this operation."});
  });
  app.addHook("onResponse",async(request,reply)=>{
    if(!request.url.startsWith("/api/"))return;
    const actor=request.securityActor??{role:"anonymous" as const,id:"unauthenticated"};
    try{await store.createSecurityAuditEvent({actorRole:actor.role,actorId:actor.id,method:request.method,path:request.url.split("?")[0]??request.url,statusCode:reply.statusCode,ip:request.ip});}catch(error){app.log.error(error);}
  });
  app.get("/", async (_request, reply) => {
    const dashboard = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
    return reply.type("text/html; charset=utf-8").send(dashboard);
  });
  app.get("/health", async () => ({ status: "ok", service: "agent-army-hq", environment: env.NODE_ENV, timestamp: new Date().toISOString() }));
  app.get("/api/system/provider", async () => getProviderStatus());
  app.post("/api/system/provider/test", async (_request, reply) => {
    if (!getProviderStatus().testable) return reply.code(409).send({ ok: false, error: "LLM provider is not configured. Set LLM_PROVIDER, LLM_API_KEY, and LLM_MODEL in the server environment." });
    try {
      const result = await testProviderConnection();
      return { ok: true, ...result };
    } catch (error) {
      const requestId = _request.id;
      app.log.error({ err: error, requestId }, "LLM provider connection test failed");
      return reply.code(502).send({ ok: false, requestId, error: "Provider connection failed. Check the server logs using this request ID." });
    }
  });
  app.get("/api/system/status", async () => ({
    service: "Agent Army HQ", version: "0.1.0", registeredAgents: (await store.listAgents()).length,
    provider: hasLiveProvider ? "openai-compatible" : isMockProvider ? "mock" : "not-configured",
    persistence: env.DATABASE_URL ? "postgresql" : "in-memory", worker: "background-queue", queueLeaseMs: env.WORKER_LEASE_MS, externalActionsEnabled: false
  }));
  app.register(async (instance) => {
    await registerAgentRoutes(instance);
    await registerMissionRoutes(instance);
    await registerMemoryRoutes(instance);
    await registerToolRoutes(instance);
    await registerResearchRoutes(instance);
    await registerImageRoutes(instance);
    await registerVideoRoutes(instance);
    await registerCollaborationRoutes(instance);
    await registerQualityRoutes(instance);
    await registerAnalyticsRoutes(instance);
    await registerLessonRoutes(instance);
    await registerSecurityRoutes(instance);
    await registerOperationsRoutes(instance);
  });
  app.setErrorHandler((error, request, reply) => {
    app.log.error({ err: error, requestId: request.id, method: request.method, url: request.url }, "Unhandled request error");
    reply.code(500).send({ error: "Internal server error", requestId: request.id });
  });
  return app;
}
