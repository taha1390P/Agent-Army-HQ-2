import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AGENTS } from "../agents/registry.js";
import { getLlmProvider } from "../providers/llm.js";
import { store } from "../storage/memory-store.js";
import { planMission } from "../orchestration/mission-planner.js";
import { planAdaptiveActions } from "../orchestration/adaptive-controller.js";
import { runMissionDebate } from "../orchestration/debate-engine.js";
const createSchema=z.object({objective:z.string().trim().min(8).max(10_000),agentIds:z.array(z.string()).min(1).max(15).optional(),selectionMode:z.enum(["auto","all","manual"]).optional()});
export async function registerMissionRoutes(app:FastifyInstance):Promise<void>{
 app.post("/api/missions",async(request,reply)=>{
  const parsed=createSchema.safeParse(request.body);
  if(!parsed.success)return reply.code(400).send({error:"Invalid mission payload",details:parsed.error.flatten()});
  const mode=parsed.data.selectionMode??(parsed.data.agentIds?"manual":"auto");
  if(mode==="manual"&&!parsed.data.agentIds)return reply.code(400).send({error:"agentIds are required for manual selection."});
  const requested=parsed.data.agentIds??[],unknown=requested.filter(id=>!AGENTS.some(a=>a.id===id));
  if(unknown.length)return reply.code(400).send({error:"Unknown agent IDs",unknown});
  const [agents,missions,reviews]=await Promise.all([store.listAgents(),store.listMissions(),store.listQualityReviews()]);
  const activeStrategy=(await store.listStrategyVersions()).find(x=>x.status==="active");
  const planning=await planMission(parsed.data.objective,agents,missions,reviews,mode,requested,activeStrategy?.key??"balanced");
  const provider=getLlmProvider(),executionMode=provider?(process.env.LLM_PROVIDER==="mock"?"mock":"live"):"not_configured";
  const mission=await store.createMission(parsed.data.objective,planning.agentIds,executionMode,planning.assignments,planning.taskPlans,mode==="auto"?activeStrategy?.id:undefined);
  await store.addEvent(mission.id,{type:"mission.created",message:"Smart allocation + mission plan ("+planning.source+") selected: "+planning.agentIds.join(", ")+". "+planning.rationale});
  return reply.code(201).send({mission,canRun:Boolean(provider),planning:{source:planning.source,rationale:planning.rationale,...(planning.warning?{warning:planning.warning}:{})},allocation:{mode,selected:planning.agentIds.map(id=>({agentId:id,...planning.assignments[id]})),strategyVersion:mode==="auto"&&activeStrategy?{id:activeStrategy.id,key:activeStrategy.key,version:activeStrategy.version}:null},message:provider?"Mission planned and queued. Start execution with POST /api/missions/:id/run.":"Mission saved, but no LLM provider is configured."});
 });
 app.get("/api/missions",async()=>({missions:await store.listMissions()}));
 app.get<{Params:{id:string}}>("/api/missions/:id",async(request,reply)=>{const mission=await store.getMission(request.params.id);if(!mission)return reply.code(404).send({error:"Mission not found"});return{mission,job:await store.getMissionJob(mission.id)};});
 app.get<{Params:{id:string}}>("/api/missions/:id/events",async(request,reply)=>{const mission=await store.getMission(request.params.id);if(!mission)return reply.code(404).send({error:"Mission not found"});return{missionId:mission.id,events:await store.listEvents(mission.id)};});
 app.get<{Params:{id:string}}>("/api/missions/:id/debates",async(request,reply)=>{const mission=await store.getMission(request.params.id);if(!mission)return reply.code(404).send({error:"Mission not found"});return{missionId:mission.id,debates:await store.listMissionDebates(mission.id)};});
 app.post<{Params:{id:string},Body:{topic?:string}}>("/api/missions/:id/debate",async(request,reply)=>{const mission=await store.getMission(request.params.id);if(!mission)return reply.code(404).send({error:"Mission not found"});if(!getLlmProvider())return reply.code(503).send({error:"LLM provider not configured"});const topicSchema=z.object({topic:z.string().trim().min(3).max(1000).optional()});const parsed=topicSchema.safeParse(request.body??{});if(!parsed.success)return reply.code(400).send({error:"Invalid debate topic",details:parsed.error.flatten()});const existing=await store.listMissionDebates(mission.id);if(existing.length>=3)return reply.code(429).send({error:"This mission has reached the maximum of three debate sessions."});try{const debate=await runMissionDebate(mission.id,parsed.data.topic);return reply.code(201).send({debate});}catch(error){const message=error instanceof Error?error.message:"Debate could not be completed.";return reply.code(message==="At least two completed specialist reports are required for a debate."?409:500).send({error:message});}});
 app.get<{Params:{id:string}}>("/api/missions/:id/control",async(request,reply)=>{const mission=await store.getMission(request.params.id);if(!mission)return reply.code(404).send({error:"Mission not found"});const reviews=await store.listQualityReviews(mission.id);return{missionId:mission.id,policy:{maxRevisionsPerTask:1,maxAdaptationRounds:2,lowQualityThreshold:60},actions:planAdaptiveActions(mission,reviews),tasks:mission.tasks.map(t=>({taskId:t.id,agentId:t.agentId,status:t.status,revisionCount:t.revisionCount??0}))};});
 app.post<{Params:{id:string}}>("/api/missions/:id/run",async(request,reply)=>{const mission=await store.getMission(request.params.id);if(!mission)return reply.code(404).send({error:"Mission not found"});if(mission.status==="running")return reply.code(409).send({error:"Mission is already running"});if(!getLlmProvider())return reply.code(503).send({error:"LLM provider not configured",required:["LLM_PROVIDER","LLM_API_KEY","LLM_MODEL"]});await store.enqueueMissionJob(mission.id);return reply.code(202).send({missionId:mission.id,status:"queued",message:"Mission added to the background worker queue."});});
}
