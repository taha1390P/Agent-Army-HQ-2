import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { store } from "../storage/memory-store.js";
import { env } from "../config/env.js";
export async function registerSecurityRoutes(app:FastifyInstance):Promise<void>{
 app.get("/api/security/status",async request=>({authenticated:true,actor:request.securityActor,rateLimitPerMinute:env.API_RATE_LIMIT_PER_MINUTE,rbac:"enabled",auditLog:"enabled",agentToolPermissions:"least-privilege defaults"}));
 app.get("/api/security/audit",async(request,reply)=>{
  if(request.securityActor?.role!=="admin")return reply.code(403).send({error:"Administrator permission required."});
  const raw=(request.query as {limit?:string}).limit??"100";
  const parsed=z.coerce.number().int().min(1).max(500).safeParse(raw);
  if(!parsed.success)return reply.code(400).send({error:"limit must be between 1 and 500."});
  return{events:await store.listSecurityAuditEvents(parsed.data)};
 });
}
