import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AGENTS } from "../agents/registry.js";
import { getToolRegistry, getTool } from "../integrations/tool-registry.js";
import { store } from "../storage/memory-store.js";
const createSchema=z.object({toolId:z.string().min(1).max(80),requestedByAgentId:z.string().min(1).max(80),title:z.string().trim().min(3).max(160),payloadSummary:z.string().trim().min(5).max(2000)});
const decisionSchema=z.object({decision:z.enum(["approved","rejected"]),note:z.string().trim().max(1000).optional()});
export async function registerToolRoutes(app:FastifyInstance):Promise<void>{
 app.get("/api/tools",async()=>({tools:getToolRegistry(),executionEnabled:false}));
 app.get<{Querystring:{status?:"pending"|"approved"|"rejected"|"expired"|"executed"}}>("/api/approvals",async request=>({approvals:await store.listToolApprovals(request.query.status)}));
 app.post("/api/approvals",async(request,reply)=>{
  const parsed=createSchema.safeParse(request.body);
  if(!parsed.success)return reply.code(400).send({error:"Invalid approval request",details:parsed.error.flatten()});
  const input=parsed.data; const tool=getTool(input.toolId);
  if(!tool)return reply.code(400).send({error:"Unknown toolId."});
  if(!AGENTS.some(agent=>agent.id===input.requestedByAgentId))return reply.code(400).send({error:"Unknown requesting agent."});
  const approval=await store.createToolApproval({...input,risk:tool.risk});
  return reply.code(201).send({approval,message:"Approval recorded. No external action has been executed."});
 });
 app.patch<{Params:{id:string}}>("/api/approvals/:id",async(request,reply)=>{
  const parsed=decisionSchema.safeParse(request.body);
  if(!parsed.success)return reply.code(400).send({error:"Invalid approval decision",details:parsed.error.flatten()});
  const approval=await store.decideToolApproval(request.params.id,parsed.data.decision,parsed.data.note);
  if(!approval)return reply.code(404).send({error:"Pending approval not found. It may already have been decided."});
  return {approval,message:"Decision recorded. This approval does not execute the tool."};
 });
}
