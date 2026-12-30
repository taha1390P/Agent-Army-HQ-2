import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import type { AgentMemory, AgentMessage, CreateAgentMessageInput, AgentRecord, Mission, MissionEvent, MissionJob, MissionTask, QualityReview, SaveMemoryInput, AgentLesson, CreateAgentLessonInput, AgentAssignment, StrategyVersion, StrategyRun, StrategyKey, StrategyExperiment, StrategyExperimentRun, StrategyEvolutionPolicy, StrategyEvolutionProposal, SkillPromotion, SkillPromotionEvidence, ResourceUsage, CreateResourceUsageInput, SecurityAuditEvent } from "../domain/types.js";
import { AGENTS } from "../agents/registry.js";
import { attachTaskDependencies } from "../orchestration/dependency-graph.js";
import type { MissionTaskPlan } from "../domain/types.js";

type MissionRow = { id:string; objective:string; status:Mission["status"]; created_at:Date|string; updated_at:Date|string; summary:string|null; error:string|null; execution_mode:Mission["executionMode"]; strategy_version_id:string|null; strategy_experiment_id:string|null; strategy_experiment_arm:"control"|"treatment"|null; strategy_experiment_key:StrategyKey|null };
type TaskRow = { id:string; agent_id:string; title:string; status:MissionTask["status"]; output:string|null; error:string|null; started_at:Date|string|null; finished_at:Date|string|null; assignment_score:number|null; assignment_reason:string|null; dependency_ids:string[]|null; task_brief:string|null; acceptance_criteria:string[]|null; revision_count:number };
const iso=(value:Date|string|null|undefined)=>value?new Date(value).toISOString():undefined;

class PostgresStore {
  private readonly pool:Pool;
  private readonly agents=new Map<string,AgentRecord>(AGENTS.map(agent=>[agent.id,{...agent,status:"idle"}]));
  constructor(connectionString:string){this.pool=new Pool({connectionString, max:10, idleTimeoutMillis:30_000, connectionTimeoutMillis:8_000});}
  async initialize():Promise<void>{
    await this.pool.query(`CREATE TABLE IF NOT EXISTS missions (id UUID PRIMARY KEY, objective TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('queued','running','completed','failed')), created_at TIMESTAMPTZ NOT NULL, updated_at TIMESTAMPTZ NOT NULL, summary TEXT, error TEXT, execution_mode TEXT NOT NULL CHECK(execution_mode IN ('live','mock','not_configured')));
    CREATE TABLE IF NOT EXISTS mission_tasks (id UUID PRIMARY KEY, mission_id UUID NOT NULL REFERENCES missions(id) ON DELETE CASCADE, agent_id TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('queued','running','completed','failed')), output TEXT, error TEXT, started_at TIMESTAMPTZ, finished_at TIMESTAMPTZ);
    CREATE INDEX IF NOT EXISTS mission_tasks_mission_idx ON mission_tasks(mission_id);
    CREATE INDEX IF NOT EXISTS missions_created_at_idx ON missions(created_at DESC);
    CREATE TABLE IF NOT EXISTS agent_runtime (agent_id TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status IN ('idle','working','disabled')), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS mission_events (id UUID PRIMARY KEY, mission_id UUID NOT NULL REFERENCES missions(id) ON DELETE CASCADE, type TEXT NOT NULL, message TEXT NOT NULL, agent_id TEXT, task_id UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE INDEX IF NOT EXISTS mission_events_mission_created_idx ON mission_events(mission_id, created_at);
    CREATE TABLE IF NOT EXISTS tool_approvals (id UUID PRIMARY KEY, tool_id TEXT NOT NULL, requested_by_agent_id TEXT NOT NULL, title TEXT NOT NULL, payload_summary TEXT NOT NULL, risk TEXT NOT NULL CHECK(risk IN ('low','medium','high','critical')), status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','expired','executed')), decision_note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE INDEX IF NOT EXISTS tool_approvals_status_created_idx ON tool_approvals(status, created_at DESC);`);
    for(const agent of AGENTS) await this.pool.query("INSERT INTO agent_runtime(agent_id,status) VALUES($1,'idle') ON CONFLICT(agent_id) DO NOTHING",[agent.id]);
  }
  async listAgents():Promise<AgentRecord[]>{
    const {rows}=await this.pool.query("SELECT agent_id,status FROM agent_runtime");
    return AGENTS.map(agent=>({...agent,status:(rows.find(row=>row.agent_id===agent.id)?.status??"idle") as AgentRecord["status"]}));
  }
  async setAgentStatus(id:string,status:AgentRecord["status"]):Promise<void>{await this.pool.query("INSERT INTO agent_runtime(agent_id,status,updated_at) VALUES($1,$2,now()) ON CONFLICT(agent_id) DO UPDATE SET status=EXCLUDED.status,updated_at=now()",[id,status]);}
  async createMission(objective:string,agentIds:string[],executionMode:Mission["executionMode"],assignments:Record<string,AgentAssignment>={},taskPlans?:MissionTaskPlan[],strategyVersionId?:string,strategyExperiment?:{id:string;arm:"control"|"treatment";key:StrategyKey}):Promise<Mission>{
    const client=await this.pool.connect();const now=new Date().toISOString();
    const planByAgent=new Map((taskPlans??[]).map(plan=>[plan.agentId,plan]));const explicitDependencies=taskPlans?Object.fromEntries(taskPlans.map(plan=>[plan.agentId,plan.dependsOn])):undefined;
    const mission:Mission={id:randomUUID(),objective,status:"queued",createdAt:now,updatedAt:now,tasks:attachTaskDependencies(agentIds.map(agentId=>{const plan=planByAgent.get(agentId);return{id:randomUUID(),agentId,title:plan?.title??AGENTS.find(a=>a.id===agentId)?.title??agentId,status:"queued",...(plan?{taskBrief:plan.brief,acceptanceCriteria:plan.acceptanceCriteria}:{}),...(assignments[agentId]?.score!==undefined?{assignmentScore:assignments[agentId].score}:{}),...(assignments[agentId]?.reason?{assignmentReason:assignments[agentId].reason}:{})};}),explicitDependencies),executionMode,...(strategyVersionId?{strategyVersionId}:{}),...(strategyExperiment?{strategyExperimentId:strategyExperiment.id,strategyExperimentArm:strategyExperiment.arm,strategyExperimentKey:strategyExperiment.key}:{})};
    try{await client.query("BEGIN");await client.query("INSERT INTO missions(id,objective,status,created_at,updated_at,execution_mode,strategy_version_id,strategy_experiment_id,strategy_experiment_arm,strategy_experiment_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",[mission.id,objective,mission.status,now,now,executionMode,strategyVersionId??null,strategyExperiment?.id??null,strategyExperiment?.arm??null,strategyExperiment?.key??null]);for(const task of mission.tasks)await client.query("INSERT INTO mission_tasks(id,mission_id,agent_id,title,status,assignment_score,assignment_reason,dependency_ids,task_brief,acceptance_criteria) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",[task.id,mission.id,task.agentId,task.title,task.status,task.assignmentScore??null,task.assignmentReason??null,JSON.stringify(task.dependencyIds??[]),task.taskBrief??null,JSON.stringify(task.acceptanceCriteria??[])]);await client.query("INSERT INTO mission_events(id,mission_id,type,message,created_at) VALUES($1,$2,$3,$4,$5)",[randomUUID(),mission.id,"mission.created","Mission created and queued.",now]);await client.query("COMMIT");return mission;}catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
  }
  private async hydrate(row:MissionRow):Promise<Mission>{
    const {rows}=await this.pool.query<TaskRow>("SELECT id,agent_id,title,status,output,error,started_at,finished_at,assignment_score,assignment_reason,dependency_ids,task_brief,acceptance_criteria,revision_count FROM mission_tasks WHERE mission_id=$1 ORDER BY title",[row.id]);
    return {id:row.id,objective:row.objective,status:row.status,createdAt:iso(row.created_at)!,updatedAt:iso(row.updated_at)!,...(row.summary!==null?{summary:row.summary}:{}),...(row.error!==null?{error:row.error}:{}),executionMode:row.execution_mode,...(row.strategy_version_id?{strategyVersionId:row.strategy_version_id}:{}),...(row.strategy_experiment_id&&row.strategy_experiment_arm&&row.strategy_experiment_key?{strategyExperimentId:row.strategy_experiment_id,strategyExperimentArm:row.strategy_experiment_arm,strategyExperimentKey:row.strategy_experiment_key}:{}),tasks:rows.map(t=>({id:t.id,agentId:t.agent_id,title:t.title,status:t.status,...(t.output!==null?{output:t.output}:{}),...(t.error!==null?{error:t.error}:{}),...(iso(t.started_at)?{startedAt:iso(t.started_at)!}:{}),...(iso(t.finished_at)?{finishedAt:iso(t.finished_at)!}:{}),...(t.assignment_score!==null?{assignmentScore:Number(t.assignment_score)}:{}),...(t.assignment_reason?{assignmentReason:t.assignment_reason}:{}),...(t.task_brief?{taskBrief:t.task_brief}:{}),acceptanceCriteria:t.acceptance_criteria??[],dependencyIds:t.dependency_ids??[],revisionCount:Number(t.revision_count??0)}))};
  }
  async addEvent(missionId:string,event:Omit<MissionEvent,"id"|"missionId"|"createdAt">):Promise<void>{
    await this.pool.query("INSERT INTO mission_events(id,mission_id,type,message,agent_id,task_id) VALUES($1,$2,$3,$4,$5,$6)",[randomUUID(),missionId,event.type,event.message,event.agentId??null,event.taskId??null]);
  }
  async listEvents(missionId:string):Promise<MissionEvent[]>{
    const {rows}=await this.pool.query("SELECT id,mission_id,type,message,agent_id,task_id,created_at FROM mission_events WHERE mission_id=$1 ORDER BY created_at ASC",[missionId]);
    return rows.map(row=>({id:row.id,missionId:row.mission_id,type:row.type,message:row.message,...(row.agent_id ? {agentId:row.agent_id} : {}),...(row.task_id ? {taskId:row.task_id} : {}),createdAt:iso(row.created_at)!}));
  }
  async getMission(id:string):Promise<Mission|undefined>{const {rows}=await this.pool.query<MissionRow>("SELECT * FROM missions WHERE id=$1",[id]);return rows[0]?this.hydrate(rows[0]):undefined;}
  async listMissions():Promise<Mission[]>{const {rows}=await this.pool.query<MissionRow>("SELECT * FROM missions ORDER BY created_at DESC LIMIT 200");return Promise.all(rows.map(row=>this.hydrate(row)));}
  async updateMission(id:string,patch:Partial<Mission>):Promise<Mission>{
    const current=await this.getMission(id);if(!current)throw new Error("Mission not found.");
    const next={...current,...patch,updatedAt:new Date().toISOString()};
    await this.pool.query("UPDATE missions SET status=$2,updated_at=$3,summary=$4,error=$5 WHERE id=$1",[id,next.status,next.updatedAt,next.summary??null,next.error??null]);return next;
  }
  async updateTask(missionId:string,taskId:string,patch:Partial<MissionTask>):Promise<Mission>{
    const current=await this.getMission(missionId);if(!current)throw new Error("Mission not found.");
    const task=current.tasks.find(item=>item.id===taskId);if(!task)throw new Error("Task not found.");
    const next={...task,...patch};
    await this.pool.query("UPDATE mission_tasks SET status=$3,output=$4,error=$5,started_at=$6,finished_at=$7,task_brief=$8,acceptance_criteria=$9::jsonb,revision_count=$10 WHERE mission_id=$1 AND id=$2",[missionId,taskId,next.status,next.output??null,next.error??null,next.startedAt??null,next.finishedAt??null,next.taskBrief??null,JSON.stringify(next.acceptanceCriteria??[]),next.revisionCount??0]);
    await this.pool.query("UPDATE missions SET updated_at=now() WHERE id=$1",[missionId]);return (await this.getMission(missionId))!;
  }

  async enqueueMissionJob(missionId:string,maxAttempts=3):Promise<MissionJob>{
    const {rows}=await this.pool.query(
      "INSERT INTO mission_jobs(id,mission_id,status,max_attempts) VALUES($1,$2,'queued',$3) ON CONFLICT(mission_id) DO UPDATE SET status=CASE WHEN mission_jobs.status='running' THEN 'running' ELSE 'queued' END,attempts=CASE WHEN mission_jobs.status='running' THEN mission_jobs.attempts ELSE 0 END,last_error=CASE WHEN mission_jobs.status='running' THEN mission_jobs.last_error ELSE NULL END,available_at=CASE WHEN mission_jobs.status='running' THEN mission_jobs.available_at ELSE now() END,locked_at=CASE WHEN mission_jobs.status='running' THEN mission_jobs.locked_at ELSE NULL END,locked_by=CASE WHEN mission_jobs.status='running' THEN mission_jobs.locked_by ELSE NULL END,updated_at=now() RETURNING *",
      [randomUUID(),missionId,maxAttempts]
    );
    return this.mapJob(rows[0]);
  }
  private mapJob(row:any):MissionJob{
    return {id:row.id,missionId:row.mission_id,status:row.status,attempts:row.attempts,maxAttempts:row.max_attempts,availableAt:iso(row.available_at)!,...(row.locked_at?{lockedAt:iso(row.locked_at)!}:{}),...(row.locked_by?{lockedBy:row.locked_by}:{}),...(row.last_error?{lastError:row.last_error}:{}),createdAt:iso(row.created_at)!,updatedAt:iso(row.updated_at)!};
  }
  async getMissionJob(missionId:string):Promise<MissionJob|undefined>{const {rows}=await this.pool.query("SELECT * FROM mission_jobs WHERE mission_id=$1",[missionId]);return rows[0]?this.mapJob(rows[0]):undefined;}
  async claimNextMissionJob(workerId:string,leaseMs=60_000):Promise<MissionJob|undefined>{
    const client=await this.pool.connect();
    try{
      await client.query("BEGIN");
      const {rows}=await client.query(
        "SELECT * FROM mission_jobs WHERE (status='queued' AND available_at<=now()) OR (status='running' AND locked_at < now() - ($2::bigint * interval '1 millisecond')) ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED",
        [leaseMs]
      );
      if(!rows[0]){await client.query("COMMIT");return undefined;}
      const claimed=await client.query("UPDATE mission_jobs SET status='running',attempts=attempts+1,locked_at=now(),locked_by=$2,updated_at=now() WHERE id=$1 RETURNING *",[rows[0].id,workerId]);
      await client.query("COMMIT");
      return this.mapJob(claimed.rows[0]);
    }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
  }
  async renewMissionJobLease(jobId:string,workerId:string,_leaseMs:number):Promise<void>{await this.pool.query("UPDATE mission_jobs SET locked_at=now(),updated_at=now() WHERE id=$1 AND status='running' AND locked_by=$2",[jobId,workerId]);}
  async completeMissionJob(jobId:string,workerId:string):Promise<void>{
    await this.pool.query("UPDATE mission_jobs SET status='completed',locked_at=NULL,locked_by=NULL,updated_at=now() WHERE id=$1 AND status='running' AND locked_by=$2",[jobId,workerId]);
  }
  async failMissionJob(jobId:string,workerId:string,error:string):Promise<void>{
    await this.pool.query("UPDATE mission_jobs SET status=CASE WHEN attempts>=max_attempts THEN 'failed' ELSE 'queued' END,available_at=now()+(LEAST(60,attempts*5)::text || ' seconds')::interval,locked_at=NULL,locked_by=NULL,last_error=$3,updated_at=now() WHERE id=$1 AND status='running' AND locked_by=$2",[jobId,workerId,error.slice(0,4000)]);
  }

  async saveMemory(input:SaveMemoryInput):Promise<AgentMemory>{
    const {rows}=await this.pool.query("INSERT INTO agent_memories(id,scope,scope_id,memory_key,content,importance) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(scope,scope_id,memory_key) DO UPDATE SET content=EXCLUDED.content,importance=EXCLUDED.importance,updated_at=now() RETURNING *",[randomUUID(),input.scope,input.scopeId,input.key,input.content,input.importance??3]);
    return this.mapMemory(rows[0]);
  }
  private mapMemory(row:any):AgentMemory{
    return {id:row.id,scope:row.scope,scopeId:row.scope_id,key:row.memory_key,content:row.content,importance:row.importance,createdAt:iso(row.created_at)!,updatedAt:iso(row.updated_at)!};
  }
  async listMemories(scope?:AgentMemory["scope"],scopeId?:string,limit=50):Promise<AgentMemory[]>{
    const {rows}=await this.pool.query("SELECT * FROM agent_memories WHERE ($1::text IS NULL OR scope=$1) AND ($2::text IS NULL OR scope_id=$2) ORDER BY importance DESC,updated_at DESC LIMIT $3",[scope??null,scopeId??null,Math.min(100,Math.max(1,limit))]);
    return rows.map(row=>this.mapMemory(row));
  }

  async createAgentMessage(input: CreateAgentMessageInput): Promise<AgentMessage> {
    const { rows } = await this.pool.query("INSERT INTO agent_messages(id,mission_id,sender_agent_id,recipient_agent_id,kind,subject,content,status) VALUES($1,$2,$3,$4,$5,$6,$7,'sent') RETURNING *", [randomUUID(), input.missionId ?? null, input.senderAgentId, input.recipientAgentId, input.kind, input.subject, input.content]);
    return this.mapAgentMessage(rows[0]);
  }
  private mapAgentMessage(row: any): AgentMessage {
    return { id: row.id, ...(row.mission_id ? { missionId: row.mission_id } : {}), senderAgentId: row.sender_agent_id, recipientAgentId: row.recipient_agent_id, kind: row.kind, subject: row.subject, content: row.content, status: row.status, createdAt: iso(row.created_at)!, updatedAt: iso(row.updated_at)! };
  }
  async listAgentMessages(agentId: string, direction: "inbox" | "sent" | "all" = "inbox", missionId?: string, limit = 50): Promise<AgentMessage[]> {
    const { rows } = await this.pool.query("SELECT * FROM agent_messages WHERE ($1='all' OR ($1='inbox' AND recipient_agent_id=$2) OR ($1='sent' AND sender_agent_id=$2)) AND ($3::uuid IS NULL OR mission_id=$3) ORDER BY created_at DESC LIMIT $4", [direction, agentId, missionId ?? null, Math.min(100, Math.max(1, limit))]);
    return rows.map(row => this.mapAgentMessage(row));
  }
  async updateAgentMessageStatus(id: string, status: AgentMessage["status"]): Promise<AgentMessage | undefined> {
    const { rows } = await this.pool.query("UPDATE agent_messages SET status=$2,updated_at=now() WHERE id=$1 RETURNING *", [id, status]);
    return rows[0] ? this.mapAgentMessage(rows[0]) : undefined;
  }
  async createToolApproval(input:import("../domain/types.js").CreateToolApprovalInput):Promise<import("../domain/types.js").ToolApproval>{
    const {rows}=await this.pool.query("INSERT INTO tool_approvals(id,tool_id,requested_by_agent_id,title,payload_summary,risk,status) VALUES($1,$2,$3,$4,$5,$6,'pending') RETURNING *",[randomUUID(),input.toolId,input.requestedByAgentId,input.title,input.payloadSummary,input.risk]);
    return this.mapToolApproval(rows[0]);
  }
  private mapToolApproval(row:any):import("../domain/types.js").ToolApproval{
    return {id:row.id,toolId:row.tool_id,requestedByAgentId:row.requested_by_agent_id,title:row.title,payloadSummary:row.payload_summary,risk:row.risk,status:row.status,...(row.decision_note?{decisionNote:row.decision_note}:{}),createdAt:iso(row.created_at)!,updatedAt:iso(row.updated_at)!};
  }
  async listToolApprovals(status?:import("../domain/types.js").ToolApprovalStatus):Promise<import("../domain/types.js").ToolApproval[]>{
    const {rows}=await this.pool.query("SELECT * FROM tool_approvals WHERE ($1::text IS NULL OR status=$1) ORDER BY created_at DESC LIMIT 200",[status??null]);
    return rows.map(row=>this.mapToolApproval(row));
  }
  async getToolApproval(id:string):Promise<import("../domain/types.js").ToolApproval|undefined>{
    const {rows}=await this.pool.query("SELECT * FROM tool_approvals WHERE id=$1",[id]);
    return rows[0]?this.mapToolApproval(rows[0]):undefined;
  }
  async consumeToolApproval(id:string):Promise<import("../domain/types.js").ToolApproval|undefined>{
    const {rows}=await this.pool.query("UPDATE tool_approvals SET status='executed',updated_at=now() WHERE id=$1 AND status='approved' RETURNING *",[id]);
    return rows[0]?this.mapToolApproval(rows[0]):undefined;
  }
  async decideToolApproval(id:string,status:"approved"|"rejected",decisionNote?:string):Promise<import("../domain/types.js").ToolApproval|undefined>{
    const {rows}=await this.pool.query("UPDATE tool_approvals SET status=$2,decision_note=$3,updated_at=now() WHERE id=$1 AND status='pending' RETURNING *",[id,status,decisionNote??null]);
    return rows[0]?this.mapToolApproval(rows[0]):undefined;
  }
  async createMissionDebate(input:Omit<import("../domain/types.js").MissionDebate,"id"|"createdAt">):Promise<import("../domain/types.js").MissionDebate>{const {rows}=await this.pool.query("INSERT INTO mission_debates(id,mission_id,topic,participants,proposals,critiques,decision,confidence,dissent) VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7,$8,$9::jsonb) RETURNING *",[randomUUID(),input.missionId,input.topic,JSON.stringify(input.participants),JSON.stringify(input.proposals),JSON.stringify(input.critiques),input.decision,input.confidence,JSON.stringify(input.dissent)]);return this.mapMissionDebate(rows[0]);}
  async listMissionDebates(missionId:string):Promise<import("../domain/types.js").MissionDebate[]>{const {rows}=await this.pool.query("SELECT * FROM mission_debates WHERE mission_id=$1 ORDER BY created_at DESC LIMIT 10",[missionId]);return rows.map(row=>this.mapMissionDebate(row));}
  private mapMissionDebate(row:any):import("../domain/types.js").MissionDebate{return{id:row.id,missionId:row.mission_id,topic:row.topic,participants:row.participants,proposals:row.proposals,critiques:row.critiques,decision:row.decision,confidence:row.confidence,dissent:row.dissent,createdAt:iso(row.created_at)!};}

  async createQualityReview(input: Omit<QualityReview, "id" | "createdAt">): Promise<QualityReview> {
    const { rows } = await this.pool.query("INSERT INTO quality_reviews(id,mission_id,task_id,agent_id,score,verdict,flags,summary) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8) RETURNING *", [randomUUID(),input.missionId,input.taskId,input.agentId,input.score,input.verdict,JSON.stringify(input.flags),input.summary]);
    return this.mapQualityReview(rows[0]);
  }
  private mapQualityReview(row:any): QualityReview {
    return { id:row.id, missionId:row.mission_id, taskId:row.task_id, agentId:row.agent_id, score:row.score, verdict:row.verdict, flags:row.flags, summary:row.summary, createdAt:iso(row.created_at)! };
  }
  async listQualityReviews(missionId?: string): Promise<QualityReview[]> {
    const { rows } = await this.pool.query("SELECT * FROM quality_reviews WHERE ($1::uuid IS NULL OR mission_id=$1) ORDER BY created_at DESC LIMIT 500", [missionId ?? null]);
    return rows.map(row=>this.mapQualityReview(row));
  }

  private mapSkillPromotion(r:any):SkillPromotion{return{id:r.id,agentId:r.agent_id,skillId:r.skill_id,skillName:r.skill_name,status:r.status,reason:r.reason,evidence:r.evidence,...(r.previous_promotion_id?{previousPromotionId:r.previous_promotion_id}:{}),createdAt:iso(r.created_at)!,...(r.resolved_at?{resolvedAt:iso(r.resolved_at)!}:{})};}
  async createSkillPromotion(input:{agentId:string;skillId:string;skillName:string;reason:string;evidence:SkillPromotionEvidence}):Promise<SkillPromotion>{
    const existing=await this.pool.query("SELECT * FROM skill_promotions WHERE agent_id=$1 AND skill_id=$2 AND status='proposed' ORDER BY created_at DESC LIMIT 1",[input.agentId,input.skillId]);if(existing.rows[0])return this.mapSkillPromotion(existing.rows[0]);
    const {rows}=await this.pool.query("INSERT INTO skill_promotions(id,agent_id,skill_id,skill_name,status,reason,evidence) VALUES($1,$2,$3,$4,'proposed',$5,$6::jsonb) RETURNING *",[randomUUID(),input.agentId,input.skillId,input.skillName,input.reason,JSON.stringify(input.evidence)]);return this.mapSkillPromotion(rows[0]);
  }
  async listSkillPromotions(agentId?:string):Promise<SkillPromotion[]>{const {rows}=await this.pool.query("SELECT * FROM skill_promotions WHERE ($1::text IS NULL OR agent_id=$1) ORDER BY created_at DESC",[agentId??null]);return rows.map(r=>this.mapSkillPromotion(r));}
  async getSkillPromotion(id:string):Promise<SkillPromotion|undefined>{const {rows}=await this.pool.query("SELECT * FROM skill_promotions WHERE id=$1",[id]);return rows[0]?this.mapSkillPromotion(rows[0]):undefined;}
  async decideSkillPromotion(id:string,decision:"approve"|"reject"):Promise<SkillPromotion|undefined>{
    const client=await this.pool.connect();try{await client.query("BEGIN");const found=await client.query("SELECT * FROM skill_promotions WHERE id=$1 FOR UPDATE",[id]);if(!found.rows[0]||found.rows[0].status!=="proposed"){await client.query("ROLLBACK");return undefined;}if(decision==="reject"){const result=await client.query("UPDATE skill_promotions SET status='rejected',resolved_at=now() WHERE id=$1 RETURNING *",[id]);await client.query("COMMIT");return this.mapSkillPromotion(result.rows[0]);}
    const item=found.rows[0];const previous=await client.query("SELECT id FROM skill_promotions WHERE agent_id=$1 AND skill_id=$2 AND status='active' FOR UPDATE",[item.agent_id,item.skill_id]);const previousId=previous.rows[0]?.id??null;if(previousId)await client.query("UPDATE skill_promotions SET status='superseded' WHERE id=$1",[previousId]);
    const result=await client.query("UPDATE skill_promotions SET status='active',previous_promotion_id=$2,resolved_at=now() WHERE id=$1 RETURNING *",[id,previousId]);await client.query("COMMIT");return this.mapSkillPromotion(result.rows[0]);
    }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
  }
  async rollbackSkillPromotion(id:string):Promise<SkillPromotion|undefined>{
    const client=await this.pool.connect();try{await client.query("BEGIN");const found=await client.query("SELECT * FROM skill_promotions WHERE id=$1 FOR UPDATE",[id]);if(!found.rows[0]||found.rows[0].status!=="active"){await client.query("ROLLBACK");return undefined;}const item=found.rows[0];const result=await client.query("UPDATE skill_promotions SET status='rolled_back',resolved_at=now() WHERE id=$1 RETURNING *",[id]);if(item.previous_promotion_id)await client.query("UPDATE skill_promotions SET status='active' WHERE id=$1 AND status='superseded'",[item.previous_promotion_id]);await client.query("COMMIT");return this.mapSkillPromotion(result.rows[0]);
    }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
  }

  async createAgentLesson(input:CreateAgentLessonInput):Promise<AgentLesson>{const {rows}=await this.pool.query("INSERT INTO agent_lessons(id,agent_id,mission_id,task_id,lesson_key,category,lesson,evidence,tags,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,'pending') ON CONFLICT(mission_id,task_id,lesson_key) DO UPDATE SET lesson=agent_lessons.lesson RETURNING *",[randomUUID(),input.agentId,input.missionId,input.taskId,input.lessonKey,input.category,input.lesson,input.evidence,JSON.stringify(input.tags)]);return this.mapAgentLesson(rows[0]);}
  private mapAgentLesson(row:any):AgentLesson{return{id:row.id,agentId:row.agent_id,missionId:row.mission_id,taskId:row.task_id,lessonKey:row.lesson_key,category:row.category,lesson:row.lesson,evidence:row.evidence,tags:row.tags,status:row.status,createdAt:iso(row.created_at)!,...(row.reviewed_at?{reviewedAt:iso(row.reviewed_at)!}:{})};}
  async listAgentLessons(agentId?:string,status?:AgentLesson["status"],limit=100):Promise<AgentLesson[]>{const {rows}=await this.pool.query("SELECT * FROM agent_lessons WHERE ($1::text IS NULL OR agent_id=$1) AND ($2::text IS NULL OR status=$2) ORDER BY created_at DESC LIMIT $3",[agentId??null,status??null,Math.min(200,Math.max(1,limit))]);return rows.map(row=>this.mapAgentLesson(row));}
  async reviewAgentLesson(id:string,status:"approved"|"rejected"):Promise<AgentLesson|undefined>{const {rows}=await this.pool.query("UPDATE agent_lessons SET status=$2,reviewed_at=now() WHERE id=$1 AND status='pending' RETURNING *",[id,status]);return rows[0]?this.mapAgentLesson(rows[0]):undefined;}

  async listStrategyVersions():Promise<StrategyVersion[]>{const {rows}=await this.pool.query("SELECT * FROM strategy_versions ORDER BY created_at DESC");return rows.map(r=>({id:r.id,key:r.strategy_key,name:r.name,version:r.version,status:r.status,createdAt:iso(r.created_at)!,...(r.activated_at?{activatedAt:iso(r.activated_at)!}:{})}));}
  async createStrategyVersion(input:{key:StrategyKey;name:string}):Promise<StrategyVersion>{const client=await this.pool.connect();try{await client.query("BEGIN");const {rows}=await client.query("SELECT COALESCE(MAX(version),0)+1 AS version FROM strategy_versions WHERE strategy_key=$1",[input.key]);const item:StrategyVersion={id:randomUUID(),...input,version:Number(rows[0].version),status:"draft",createdAt:new Date().toISOString()};await client.query("INSERT INTO strategy_versions(id,strategy_key,name,version,status,created_at) VALUES($1,$2,$3,$4,'draft',$5)",[item.id,item.key,item.name,item.version,item.createdAt]);await client.query("COMMIT");return item;}catch(e){await client.query("ROLLBACK");throw e;}finally{client.release();}}
  async activateStrategyVersion(id:string):Promise<StrategyVersion|undefined>{const client=await this.pool.connect();try{await client.query("BEGIN");const found=await client.query("SELECT id FROM strategy_versions WHERE id=$1 FOR UPDATE",[id]);if(!found.rows[0]){await client.query("ROLLBACK");return undefined;}await client.query("UPDATE strategy_versions SET status='archived' WHERE status='active'");await client.query("UPDATE strategy_versions SET status='active',activated_at=now() WHERE id=$1",[id]);await client.query("COMMIT");return (await this.listStrategyVersions()).find(x=>x.id===id);}catch(e){await client.query("ROLLBACK");throw e;}finally{client.release();}}
  async recordStrategyRun(input:Omit<StrategyRun,"id"|"createdAt">):Promise<StrategyRun>{const {rows}=await this.pool.query("INSERT INTO strategy_runs(id,mission_id,strategy_version_id,status,duration_ms,completed_tasks,failed_tasks,average_structural_quality,output_characters,estimated_tokens,actual_cost_usd) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(mission_id) DO UPDATE SET status=EXCLUDED.status,duration_ms=EXCLUDED.duration_ms,completed_tasks=EXCLUDED.completed_tasks,failed_tasks=EXCLUDED.failed_tasks,average_structural_quality=EXCLUDED.average_structural_quality,output_characters=EXCLUDED.output_characters,estimated_tokens=EXCLUDED.estimated_tokens,actual_cost_usd=EXCLUDED.actual_cost_usd RETURNING *",[randomUUID(),input.missionId,input.strategyVersionId,input.status,input.durationMs,input.completedTasks,input.failedTasks,input.averageStructuralQuality,input.outputCharacters,input.estimatedTokens,input.actualCostUsd]);const r=rows[0];return{id:r.id,missionId:r.mission_id,strategyVersionId:r.strategy_version_id,status:r.status,durationMs:Number(r.duration_ms),completedTasks:r.completed_tasks,failedTasks:r.failed_tasks,averageStructuralQuality:r.average_structural_quality,outputCharacters:r.output_characters,estimatedTokens:r.estimated_tokens,actualCostUsd:r.actual_cost_usd===null?null:Number(r.actual_cost_usd),createdAt:iso(r.created_at)!};}
  async listStrategyRuns(strategyVersionId?:string):Promise<StrategyRun[]>{const {rows}=await this.pool.query("SELECT * FROM strategy_runs WHERE ($1::uuid IS NULL OR strategy_version_id=$1) ORDER BY created_at DESC LIMIT 300",[strategyVersionId??null]);return rows.map(r=>({id:r.id,missionId:r.mission_id,strategyVersionId:r.strategy_version_id,status:r.status,durationMs:Number(r.duration_ms),completedTasks:r.completed_tasks,failedTasks:r.failed_tasks,averageStructuralQuality:r.average_structural_quality,outputCharacters:r.output_characters,estimatedTokens:r.estimated_tokens,actualCostUsd:r.actual_cost_usd===null?null:Number(r.actual_cost_usd),createdAt:iso(r.created_at)!}));}


  async createStrategyExperiment(input:{name:string;controlKey:StrategyKey;treatmentKey:StrategyKey;minSamplesPerArm:number;maxSamplesPerArm:number}):Promise<StrategyExperiment>{const item:StrategyExperiment={id:randomUUID(),...input,status:"draft",createdAt:new Date().toISOString()};await this.pool.query("INSERT INTO strategy_experiments(id,name,control_key,treatment_key,status,min_samples_per_arm,max_samples_per_arm,created_at) VALUES($1,$2,$3,$4,'draft',$5,$6,$7)",[item.id,item.name,item.controlKey,item.treatmentKey,item.minSamplesPerArm,item.maxSamplesPerArm,item.createdAt]);return item;}
  private mapStrategyExperiment(r:any):StrategyExperiment{return{id:r.id,name:r.name,controlKey:r.control_key,treatmentKey:r.treatment_key,status:r.status,minSamplesPerArm:r.min_samples_per_arm,maxSamplesPerArm:r.max_samples_per_arm,createdAt:iso(r.created_at)!,...(r.started_at?{startedAt:iso(r.started_at)!}:{}),...(r.completed_at?{completedAt:iso(r.completed_at)!}:{})};}
  async listStrategyExperiments():Promise<StrategyExperiment[]>{const {rows}=await this.pool.query("SELECT * FROM strategy_experiments ORDER BY created_at DESC");return rows.map(r=>this.mapStrategyExperiment(r));}
  async getStrategyExperiment(id:string):Promise<StrategyExperiment|undefined>{const {rows}=await this.pool.query("SELECT * FROM strategy_experiments WHERE id=$1",[id]);return rows[0]?this.mapStrategyExperiment(rows[0]):undefined;}
  async getActiveStrategyExperiment():Promise<StrategyExperiment|undefined>{const {rows}=await this.pool.query("SELECT * FROM strategy_experiments WHERE status='running' ORDER BY started_at DESC LIMIT 1");return rows[0]?this.mapStrategyExperiment(rows[0]):undefined;}
  async updateStrategyExperiment(id:string,patch:Partial<Pick<StrategyExperiment,"status"|"startedAt"|"completedAt">>):Promise<StrategyExperiment|undefined>{const {rows}=await this.pool.query("UPDATE strategy_experiments SET status=COALESCE($2,status),started_at=COALESCE($3,started_at),completed_at=COALESCE($4,completed_at) WHERE id=$1 RETURNING *",[id,patch.status??null,patch.startedAt??null,patch.completedAt??null]);return rows[0]?this.mapStrategyExperiment(rows[0]):undefined;}
  async recordStrategyExperimentRun(input:Omit<StrategyExperimentRun,"id"|"createdAt">):Promise<StrategyExperimentRun>{const {rows}=await this.pool.query("INSERT INTO strategy_experiment_runs(id,experiment_id,mission_id,arm,strategy_key,status,duration_ms,completed_tasks,failed_tasks,average_structural_quality,estimated_tokens,actual_cost_usd) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT(mission_id) DO UPDATE SET status=EXCLUDED.status,duration_ms=EXCLUDED.duration_ms,completed_tasks=EXCLUDED.completed_tasks,failed_tasks=EXCLUDED.failed_tasks,average_structural_quality=EXCLUDED.average_structural_quality,estimated_tokens=EXCLUDED.estimated_tokens,actual_cost_usd=EXCLUDED.actual_cost_usd RETURNING *",[randomUUID(),input.experimentId,input.missionId,input.arm,input.strategyKey,input.status,input.durationMs,input.completedTasks,input.failedTasks,input.averageStructuralQuality,input.estimatedTokens,input.actualCostUsd]);const r=rows[0];return{id:r.id,experimentId:r.experiment_id,missionId:r.mission_id,arm:r.arm,strategyKey:r.strategy_key,status:r.status,durationMs:Number(r.duration_ms),completedTasks:r.completed_tasks,failedTasks:r.failed_tasks,averageStructuralQuality:r.average_structural_quality,estimatedTokens:r.estimated_tokens,actualCostUsd:r.actual_cost_usd===null?null:Number(r.actual_cost_usd),createdAt:iso(r.created_at)!};}
  async listStrategyExperimentRuns(experimentId:string):Promise<StrategyExperimentRun[]>{const {rows}=await this.pool.query("SELECT * FROM strategy_experiment_runs WHERE experiment_id=$1 ORDER BY created_at",[experimentId]);return rows.map(r=>({id:r.id,experimentId:r.experiment_id,missionId:r.mission_id,arm:r.arm,strategyKey:r.strategy_key,status:r.status,durationMs:Number(r.duration_ms),completedTasks:r.completed_tasks,failedTasks:r.failed_tasks,averageStructuralQuality:r.average_structural_quality,estimatedTokens:r.estimated_tokens,actualCostUsd:r.actual_cost_usd===null?null:Number(r.actual_cost_usd),createdAt:iso(r.created_at)!}));}


  async getStrategyEvolutionPolicy():Promise<StrategyEvolutionPolicy>{const {rows}=await this.pool.query("SELECT policy FROM strategy_evolution_settings WHERE id=1");return rows[0]?.policy??"recommend_only";}
  async setStrategyEvolutionPolicy(policy:StrategyEvolutionPolicy):Promise<StrategyEvolutionPolicy>{await this.pool.query("INSERT INTO strategy_evolution_settings(id,policy) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET policy=EXCLUDED.policy,updated_at=now()",[policy]);return policy;}
  private mapStrategyEvolutionProposal(r:any):StrategyEvolutionProposal{return{id:r.id,experimentId:r.experiment_id,strategyVersionId:r.strategy_version_id,recommendedKey:r.recommended_key,...(r.previous_strategy_version_id?{previousStrategyVersionId:r.previous_strategy_version_id}:{}),status:r.status,reason:r.reason,evidence:r.evidence,createdAt:iso(r.created_at)!,...(r.resolved_at?{resolvedAt:iso(r.resolved_at)!}:{})};}
  async createStrategyEvolutionProposal(input:Omit<StrategyEvolutionProposal,"id"|"createdAt">):Promise<StrategyEvolutionProposal>{const id=randomUUID();const {rows}=await this.pool.query("INSERT INTO strategy_evolution_proposals(id,experiment_id,strategy_version_id,recommended_key,previous_strategy_version_id,status,reason,evidence) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(experiment_id) DO UPDATE SET experiment_id=EXCLUDED.experiment_id RETURNING *",[id,input.experimentId,input.strategyVersionId,input.recommendedKey,input.previousStrategyVersionId??null,input.status,input.reason,JSON.stringify(input.evidence)]);return this.mapStrategyEvolutionProposal(rows[0]);}
  async listStrategyEvolutionProposals():Promise<StrategyEvolutionProposal[]>{const {rows}=await this.pool.query("SELECT * FROM strategy_evolution_proposals ORDER BY created_at DESC");return rows.map(r=>this.mapStrategyEvolutionProposal(r));}
  async getStrategyEvolutionProposal(id:string):Promise<StrategyEvolutionProposal|undefined>{const {rows}=await this.pool.query("SELECT * FROM strategy_evolution_proposals WHERE id=$1",[id]);return rows[0]?this.mapStrategyEvolutionProposal(rows[0]):undefined;}
  async updateStrategyEvolutionProposal(id:string,patch:Partial<Pick<StrategyEvolutionProposal,"status"|"resolvedAt"|"previousStrategyVersionId">>):Promise<StrategyEvolutionProposal|undefined>{const {rows}=await this.pool.query("UPDATE strategy_evolution_proposals SET status=COALESCE($2,status),resolved_at=COALESCE($3,resolved_at),previous_strategy_version_id=COALESCE($4,previous_strategy_version_id) WHERE id=$1 RETURNING *",[id,patch.status??null,patch.resolvedAt??null,patch.previousStrategyVersionId??null]);return rows[0]?this.mapStrategyEvolutionProposal(rows[0]):undefined;}

  async checkHealth(){
    try{
      await this.pool.query("SELECT 1");
      const table=await this.pool.query("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present");
      if(!table.rows[0]?.present)return{status:"degraded" as const,mode:"postgresql" as const,durable:true,migrationStatus:"missing" as const,appliedMigrations:0,latestMigration:null,detail:"Database is reachable, but schema_migrations is missing. Run npm run db:migrate."};
      const {rows}=await this.pool.query("SELECT version FROM schema_migrations ORDER BY version");
      const applied=rows.map((row:any)=>String(row.version));
      const required=Array.from({length:20},(_,i)=>String(i+1).padStart(3,"0")+"_").map((prefix)=>applied.some(version=>version.startsWith(prefix)));
      const current=required.every(Boolean)&&applied.includes("020_security_audit_events");
      return{status:current?"healthy" as const:"degraded" as const,mode:"postgresql" as const,durable:true,migrationStatus:current?"current" as const:"pending" as const,appliedMigrations:applied.length,latestMigration:applied.at(-1)??null,detail:current?"Database reachable and all registered migrations are applied.":"Database reachable, but migration 020 or an earlier migration is still pending."};
    }catch{
      return{status:"unhealthy" as const,mode:"postgresql" as const,durable:true,migrationStatus:"unknown" as const,appliedMigrations:0,latestMigration:null,detail:"Database health check failed. Inspect server logs and DATABASE_URL without exposing credentials."};
    }
  }

  async createSecurityAuditEvent(input:Omit<SecurityAuditEvent,"id"|"createdAt">):Promise<SecurityAuditEvent>{const {rows}=await this.pool.query("INSERT INTO security_audit_events(id,actor_role,actor_id,method,path,status_code,ip) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",[randomUUID(),input.actorRole,input.actorId,input.method,input.path,input.statusCode,input.ip]);return this.mapSecurityAuditEvent(rows[0]);}
  private mapSecurityAuditEvent(r:any):SecurityAuditEvent{return{id:r.id,actorRole:r.actor_role,actorId:r.actor_id,method:r.method,path:r.path,statusCode:Number(r.status_code),ip:r.ip,createdAt:iso(r.created_at)!};}
  async listSecurityAuditEvents(limit=100):Promise<SecurityAuditEvent[]>{const {rows}=await this.pool.query("SELECT * FROM security_audit_events ORDER BY created_at DESC LIMIT $1",[Math.min(500,Math.max(1,limit))]);return rows.map(r=>this.mapSecurityAuditEvent(r));}

  private mapResourceUsage(r:any):ResourceUsage{return{id:r.id,missionId:r.mission_id,taskId:r.task_id,agentId:r.agent_id,provider:r.provider,model:r.model,status:r.status,promptTokens:r.prompt_tokens===null?null:Number(r.prompt_tokens),completionTokens:r.completion_tokens===null?null:Number(r.completion_tokens),totalTokens:r.total_tokens===null?null:Number(r.total_tokens),estimatedTokens:Number(r.estimated_tokens),latencyMs:r.latency_ms===null?null:Number(r.latency_ms),costUsd:r.cost_usd===null?null:Number(r.cost_usd),...(r.error?{error:r.error}:{}),createdAt:iso(r.created_at)!,...(r.completed_at?{completedAt:iso(r.completed_at)!}:{})};}
  async reserveResourceUsage(input:CreateResourceUsageInput,maxMissionTokens:number):Promise<ResourceUsage|undefined>{
    const client=await this.pool.connect();try{await client.query("BEGIN");await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[input.missionId]);
      const used=await client.query("SELECT COALESCE(SUM(estimated_tokens),0)::bigint AS total FROM mission_resource_usage WHERE mission_id=$1",[input.missionId]);
      if(maxMissionTokens>0&&Number(used.rows[0].total)+input.estimatedTokens>maxMissionTokens){await client.query("ROLLBACK");return undefined;}
      const {rows}=await client.query("INSERT INTO mission_resource_usage(id,mission_id,task_id,agent_id,provider,model,status,estimated_tokens) VALUES($1,$2,$3,$4,$5,$6,'running',$7) RETURNING *",[randomUUID(),input.missionId,input.taskId,input.agentId,input.provider,input.model,input.estimatedTokens]);
      await client.query("COMMIT");return this.mapResourceUsage(rows[0]);
    }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
  }
  async finishResourceUsage(id:string,patch:Partial<Pick<ResourceUsage,"status"|"promptTokens"|"completionTokens"|"totalTokens"|"estimatedTokens"|"latencyMs"|"costUsd"|"error">>):Promise<ResourceUsage|undefined>{
    const {rows}=await this.pool.query("UPDATE mission_resource_usage SET status=COALESCE($2,status),prompt_tokens=COALESCE($3,prompt_tokens),completion_tokens=COALESCE($4,completion_tokens),total_tokens=COALESCE($5,total_tokens),estimated_tokens=COALESCE($6,estimated_tokens),latency_ms=COALESCE($7,latency_ms),cost_usd=$8,error=$9,completed_at=now() WHERE id=$1 RETURNING *",[id,patch.status??null,patch.promptTokens??null,patch.completionTokens??null,patch.totalTokens??null,patch.estimatedTokens??null,patch.latencyMs??null,patch.costUsd??null,patch.error??null]);
    return rows[0]?this.mapResourceUsage(rows[0]):undefined;
  }
  async listResourceUsage(missionId?:string):Promise<ResourceUsage[]>{const {rows}=await this.pool.query("SELECT * FROM mission_resource_usage WHERE ($1::uuid IS NULL OR mission_id=$1) ORDER BY created_at DESC",[missionId??null]);return rows.map(r=>this.mapResourceUsage(r));}

  async close():Promise<void>{await this.pool.end();}
}
export { PostgresStore };
