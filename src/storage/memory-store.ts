import { randomUUID } from "node:crypto";
import type { AgentMemory, AgentMessage, CreateAgentMessageInput, AgentRecord, Mission, MissionEvent, MissionJob, MissionTask, QualityReview, SaveMemoryInput, AgentLesson, CreateAgentLessonInput, AgentAssignment, StrategyVersion, StrategyRun, StrategyKey, StrategyExperiment, StrategyExperimentRun, StrategyEvolutionPolicy, StrategyEvolutionProposal, SkillPromotion, SkillPromotionEvidence, ResourceUsage, CreateResourceUsageInput, SecurityAuditEvent, SecurityActor } from "../domain/types.js";
import { AGENTS } from "../agents/registry.js";
import { attachTaskDependencies } from "../orchestration/dependency-graph.js";
import type { MissionTaskPlan } from "../domain/types.js";

class MemoryStore {
  private readonly agents = new Map<string, AgentRecord>(AGENTS.map((agent) => [agent.id, { ...agent, status: "idle" }]));
  private readonly missions = new Map<string, Mission>();
  private readonly events = new Map<string, MissionEvent[]>();
  private readonly jobs = new Map<string, MissionJob>();
  private readonly memories = new Map<string, AgentMemory>();
  private readonly messages = new Map<string, AgentMessage>();
  private readonly qualityReviews = new Map<string, QualityReview>();
  private readonly missionDebates = new Map<string, import("../domain/types.js").MissionDebate[]>();
  private readonly agentLessons = new Map<string, AgentLesson>();
  private readonly approvals = new Map<string, import('../domain/types.js').ToolApproval>();
  private readonly strategyVersions = new Map<string,StrategyVersion>();
  private readonly strategyRuns = new Map<string,StrategyRun>();
  private readonly strategyExperiments = new Map<string,StrategyExperiment>();
  private readonly strategyExperimentRuns = new Map<string,StrategyExperimentRun>();
  private strategyEvolutionPolicy:StrategyEvolutionPolicy="recommend_only";
  private readonly strategyEvolutionProposals=new Map<string,StrategyEvolutionProposal>();
  private readonly skillPromotions=new Map<string,SkillPromotion>();
  private readonly resourceUsage=new Map<string,ResourceUsage>();
  private readonly securityAudit:SecurityAuditEvent[]=[];

  async initialize(): Promise<void> { if(![...this.strategyVersions.values()].some(x=>x.status==="active")){const now=new Date().toISOString();const item:StrategyVersion={id:randomUUID(),key:"balanced",name:"Default balanced",version:1,status:"active",createdAt:now,activatedAt:now};this.strategyVersions.set(item.id,item);} }
  async listAgents(): Promise<AgentRecord[]> { return [...this.agents.values()]; }
  async getAgent(id: string): Promise<AgentRecord | undefined> { return this.agents.get(id); }
  async setAgentStatus(id: string, status: AgentRecord["status"]): Promise<void> {
    const agent = this.agents.get(id);
    if (agent) this.agents.set(id, { ...agent, status });
  }
  async createMission(objective: string, agentIds: string[], executionMode: Mission["executionMode"], assignments: Record<string, AgentAssignment> = {}, taskPlans?: MissionTaskPlan[], strategyVersionId?:string, strategyExperiment?:{id:string;arm:"control"|"treatment";key:StrategyKey}): Promise<Mission> {
    const now = new Date().toISOString();
    const planByAgent = new Map((taskPlans ?? []).map(plan => [plan.agentId,plan]));
    const explicitDependencies = taskPlans ? Object.fromEntries(taskPlans.map(plan => [plan.agentId,plan.dependsOn])) : undefined;
    const tasks: MissionTask[] = attachTaskDependencies(agentIds.map((agentId) => {
      const plan = planByAgent.get(agentId);
      return { id: randomUUID(), agentId, title: plan?.title ?? this.agents.get(agentId)?.title ?? agentId, status: "queued", ...(plan ? { taskBrief:plan.brief, acceptanceCriteria:plan.acceptanceCriteria } : {}), ...(assignments[agentId]?.score !== undefined ? { assignmentScore: assignments[agentId].score } : {}), ...(assignments[agentId]?.reason ? { assignmentReason: assignments[agentId].reason } : {}) };
    }), explicitDependencies);
    const mission: Mission = { id: randomUUID(), objective, status: "queued", createdAt: now, updatedAt: now, tasks, executionMode, ...(strategyVersionId?{strategyVersionId}:{}),...(strategyExperiment?{strategyExperimentId:strategyExperiment.id,strategyExperimentArm:strategyExperiment.arm,strategyExperimentKey:strategyExperiment.key}:{}) };
    this.missions.set(mission.id, mission);
    await this.addEvent(mission.id, { type: "mission.created", message: "Mission created and queued." });
    return mission;
  }
  async getMission(id: string): Promise<Mission | undefined> { return this.missions.get(id); }
  async enqueueMissionJob(missionId: string, maxAttempts = 3): Promise<MissionJob> {
    const existing = [...this.jobs.values()].find((job) => job.missionId === missionId);
    if (existing && existing.status === "running") return existing;
    const now = new Date().toISOString();
    let job: MissionJob;
    if (existing) {
      const { lockedAt: _lockedAt, lockedBy: _lockedBy, lastError: _lastError, ...rest } = existing;
      job = { ...rest, status: "queued", attempts: existing.status === "running" ? existing.attempts : 0, availableAt: now, updatedAt: now };
    } else {
      job = { id: randomUUID(), missionId, status: "queued", attempts: 0, maxAttempts, availableAt: now, createdAt: now, updatedAt: now };
    }
    this.jobs.set(job.id, job);
    return job;
  }
  async getMissionJob(missionId: string): Promise<MissionJob | undefined> { return [...this.jobs.values()].find((job) => job.missionId === missionId); }
  async claimNextMissionJob(workerId: string, leaseMs = 60_000): Promise<MissionJob | undefined> {
    const now = Date.now();
    const candidate = [...this.jobs.values()]
      .filter((job) => (job.status === "queued" && Date.parse(job.availableAt) <= now) || (job.status === "running" && job.lockedAt && Date.parse(job.lockedAt) + leaseMs <= now))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
    if (!candidate) return undefined;
    const claimed: MissionJob = { ...candidate, status: "running", attempts: candidate.attempts + 1, lockedAt: new Date(now).toISOString(), lockedBy: workerId, updatedAt: new Date(now).toISOString() };
    this.jobs.set(claimed.id, claimed);
    return claimed;
  }
  async renewMissionJobLease(jobId: string, workerId: string, _leaseMs: number): Promise<void> {
    const job = this.jobs.get(jobId);
    if (job?.status === "running" && job.lockedBy === workerId) this.jobs.set(jobId, { ...job, lockedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  }
  async completeMissionJob(jobId: string, workerId: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (job?.status === "running" && job.lockedBy === workerId) {
      const { lockedAt: _lockedAt, lockedBy: _lockedBy, ...rest } = job;
      this.jobs.set(jobId, { ...rest, status: "completed", updatedAt: new Date().toISOString() });
    }
  }
  async failMissionJob(jobId: string, workerId: string, error: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job || job.status !== "running" || job.lockedBy !== workerId) return;
    const terminal = job.attempts >= job.maxAttempts;
    const { lockedAt: _lockedAt, lockedBy: _lockedBy, ...rest } = job;
    this.jobs.set(jobId, { ...rest, status: terminal ? "failed" : "queued", availableAt: new Date(Date.now() + Math.min(60_000, job.attempts * 5_000)).toISOString(), lastError: error, updatedAt: new Date().toISOString() });
  }

  async addEvent(missionId: string, event: Omit<MissionEvent, "id" | "missionId" | "createdAt">): Promise<void> {
    const entry: MissionEvent = { ...event, id: randomUUID(), missionId, createdAt: new Date().toISOString() };
    this.events.set(missionId, [...(this.events.get(missionId) ?? []), entry]);
  }
  async listEvents(missionId: string): Promise<MissionEvent[]> { return this.events.get(missionId) ?? []; }

  async saveMemory(input: SaveMemoryInput): Promise<AgentMemory> {
    const mapKey = `${input.scope}:${input.scopeId}:${input.key}`;
    const existing = this.memories.get(mapKey);
    const now = new Date().toISOString();
    const memory: AgentMemory = { id: existing?.id ?? randomUUID(), scope: input.scope, scopeId: input.scopeId, key: input.key, content: input.content, importance: input.importance ?? 3, createdAt: existing?.createdAt ?? now, updatedAt: now };
    this.memories.set(mapKey, memory);
    return memory;
  }
  async listMemories(scope?: AgentMemory["scope"], scopeId?: string, limit = 50): Promise<AgentMemory[]> {
    return [...this.memories.values()].filter((memory) => (!scope || memory.scope === scope) && (!scopeId || memory.scopeId === scopeId)).sort((a, b) => b.importance - a.importance || b.updatedAt.localeCompare(a.updatedAt)).slice(0, Math.min(100, Math.max(1, limit)));
  }
  async createAgentMessage(input: CreateAgentMessageInput): Promise<AgentMessage> {
    const now = new Date().toISOString();
    const message: AgentMessage = { id: randomUUID(), ...input, status: "sent", createdAt: now, updatedAt: now };
    this.messages.set(message.id, message);
    return message;
  }
  async listAgentMessages(agentId: string, direction: "inbox" | "sent" | "all" = "inbox", missionId?: string, limit = 50): Promise<AgentMessage[]> {
    return [...this.messages.values()]
      .filter(message => direction === "all" || (direction === "inbox" ? message.recipientAgentId === agentId : message.senderAgentId === agentId))
      .filter(message => !missionId || message.missionId === missionId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, Math.min(100, Math.max(1, limit)));
  }
  async updateAgentMessageStatus(id: string, status: AgentMessage["status"]): Promise<AgentMessage | undefined> {
    const current = this.messages.get(id);
    if (!current) return undefined;
    const updated = { ...current, status, updatedAt: new Date().toISOString() };
    this.messages.set(id, updated);
    return updated;
  }
  async createToolApproval(input: import("../domain/types.js").CreateToolApprovalInput): Promise<import("../domain/types.js").ToolApproval> {
    const now = new Date().toISOString();
    const approval = { id: randomUUID(), ...input, status: "pending" as const, createdAt: now, updatedAt: now };
    this.approvals.set(approval.id, approval);
    return approval;
  }
  async listToolApprovals(status?: import("../domain/types.js").ToolApprovalStatus): Promise<import("../domain/types.js").ToolApproval[]> {
    return [...this.approvals.values()].filter(item => !status || item.status === status).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  }
  async getToolApproval(id: string): Promise<import("../domain/types.js").ToolApproval | undefined> { return this.approvals.get(id); }
  async consumeToolApproval(id: string): Promise<import("../domain/types.js").ToolApproval | undefined> {
    const current = this.approvals.get(id);
    if (!current || current.status !== "approved") return undefined;
    const updated = { ...current, status: "executed" as const, updatedAt: new Date().toISOString() };
    this.approvals.set(id, updated);
    return updated;
  }
  async decideToolApproval(id: string, status: "approved" | "rejected", decisionNote?: string): Promise<import("../domain/types.js").ToolApproval | undefined> {
    const current = this.approvals.get(id);
    if (!current || current.status !== "pending") return undefined;
    const updated = { ...current, status, ...(decisionNote ? { decisionNote } : {}), updatedAt: new Date().toISOString() };
    this.approvals.set(id, updated);
    return updated;
  }
  async createMissionDebate(input:Omit<import("../domain/types.js").MissionDebate,"id"|"createdAt">):Promise<import("../domain/types.js").MissionDebate>{const item={id:randomUUID(),...input,createdAt:new Date().toISOString()};this.missionDebates.set(item.missionId,[...(this.missionDebates.get(item.missionId)??[]),item]);return item;}
  async listMissionDebates(missionId:string):Promise<import("../domain/types.js").MissionDebate[]>{return this.missionDebates.get(missionId)??[];}

  async createQualityReview(input: Omit<QualityReview, "id" | "createdAt">): Promise<QualityReview> {
    const review: QualityReview = { id: randomUUID(), ...input, createdAt: new Date().toISOString() };
    this.qualityReviews.set(review.id, review);
    return review;
  }
  async listQualityReviews(missionId?: string): Promise<QualityReview[]> {
    return [...this.qualityReviews.values()].filter(item => !missionId || item.missionId === missionId).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  }


  async listStrategyVersions():Promise<StrategyVersion[]>{return [...this.strategyVersions.values()].sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}
  async createStrategyVersion(input:{key:StrategyKey;name:string}):Promise<StrategyVersion>{const version=1+Math.max(0,...[...this.strategyVersions.values()].filter(x=>x.key===input.key).map(x=>x.version));const item:StrategyVersion={id:randomUUID(),...input,version,status:"draft",createdAt:new Date().toISOString()};this.strategyVersions.set(item.id,item);return item;}
  async activateStrategyVersion(id:string):Promise<StrategyVersion|undefined>{const target=this.strategyVersions.get(id);if(!target)return undefined;const now=new Date().toISOString();for(const [key,item] of this.strategyVersions)this.strategyVersions.set(key,{...item,status:item.id===id?"active":"archived",...(item.id===id?{activatedAt:now}:{})});return this.strategyVersions.get(id);}
  async recordStrategyRun(input:Omit<StrategyRun,"id"|"createdAt">):Promise<StrategyRun>{const old=[...this.strategyRuns.values()].find(x=>x.missionId===input.missionId);const item:StrategyRun={id:old?.id??randomUUID(),...input,createdAt:old?.createdAt??new Date().toISOString()};this.strategyRuns.set(item.id,item);return item;}
  async listStrategyRuns(strategyVersionId?:string):Promise<StrategyRun[]>{return [...this.strategyRuns.values()].filter(x=>!strategyVersionId||x.strategyVersionId===strategyVersionId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}


  async createStrategyExperiment(input:{name:string;controlKey:StrategyKey;treatmentKey:StrategyKey;minSamplesPerArm:number;maxSamplesPerArm:number}):Promise<StrategyExperiment>{const item:StrategyExperiment={id:randomUUID(),...input,status:"draft",createdAt:new Date().toISOString()};this.strategyExperiments.set(item.id,item);return item;}
  async listStrategyExperiments():Promise<StrategyExperiment[]>{return [...this.strategyExperiments.values()].sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}
  async getStrategyExperiment(id:string):Promise<StrategyExperiment|undefined>{return this.strategyExperiments.get(id);}
  async getActiveStrategyExperiment():Promise<StrategyExperiment|undefined>{return [...this.strategyExperiments.values()].find(x=>x.status==="running");}
  async updateStrategyExperiment(id:string,patch:Partial<Pick<StrategyExperiment,"status"|"startedAt"|"completedAt">>):Promise<StrategyExperiment|undefined>{const old=this.strategyExperiments.get(id);if(!old)return undefined;const next={...old,...patch};this.strategyExperiments.set(id,next);return next;}
  async recordStrategyExperimentRun(input:Omit<StrategyExperimentRun,"id"|"createdAt">):Promise<StrategyExperimentRun>{const old=[...this.strategyExperimentRuns.values()].find(x=>x.missionId===input.missionId);const item:StrategyExperimentRun={id:old?.id??randomUUID(),...input,createdAt:old?.createdAt??new Date().toISOString()};this.strategyExperimentRuns.set(item.id,item);return item;}
  async listStrategyExperimentRuns(experimentId:string):Promise<StrategyExperimentRun[]>{return [...this.strategyExperimentRuns.values()].filter(x=>x.experimentId===experimentId).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));}


  async getStrategyEvolutionPolicy():Promise<StrategyEvolutionPolicy>{return this.strategyEvolutionPolicy;}
  async setStrategyEvolutionPolicy(policy:StrategyEvolutionPolicy):Promise<StrategyEvolutionPolicy>{this.strategyEvolutionPolicy=policy;return policy;}
  async createStrategyEvolutionProposal(input:Omit<StrategyEvolutionProposal,"id"|"createdAt">):Promise<StrategyEvolutionProposal>{const old=[...this.strategyEvolutionProposals.values()].find(x=>x.experimentId===input.experimentId);if(old)return old;const item:StrategyEvolutionProposal={id:randomUUID(),...input,createdAt:new Date().toISOString()};this.strategyEvolutionProposals.set(item.id,item);return item;}
  async listStrategyEvolutionProposals():Promise<StrategyEvolutionProposal[]>{return [...this.strategyEvolutionProposals.values()].sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}
  async getStrategyEvolutionProposal(id:string):Promise<StrategyEvolutionProposal|undefined>{return this.strategyEvolutionProposals.get(id);}
  async updateStrategyEvolutionProposal(id:string,patch:Partial<Pick<StrategyEvolutionProposal,"status"|"resolvedAt"|"previousStrategyVersionId">>):Promise<StrategyEvolutionProposal|undefined>{const old=this.strategyEvolutionProposals.get(id);if(!old)return undefined;const next={...old,...patch};this.strategyEvolutionProposals.set(id,next);return next;}

  async createSkillPromotion(input:{agentId:string;skillId:string;skillName:string;reason:string;evidence:SkillPromotionEvidence}):Promise<SkillPromotion>{
    const existing=[...this.skillPromotions.values()].find(x=>x.agentId===input.agentId&&x.skillId===input.skillId&&x.status==="proposed");if(existing)return existing;
    const item:SkillPromotion={id:randomUUID(),...input,status:"proposed",createdAt:new Date().toISOString()};this.skillPromotions.set(item.id,item);return item;
  }
  async listSkillPromotions(agentId?:string):Promise<SkillPromotion[]>{return [...this.skillPromotions.values()].filter(x=>!agentId||x.agentId===agentId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}
  async getSkillPromotion(id:string):Promise<SkillPromotion|undefined>{return this.skillPromotions.get(id);}
  async decideSkillPromotion(id:string,decision:"approve"|"reject"):Promise<SkillPromotion|undefined>{
    const item=this.skillPromotions.get(id);if(!item||item.status!=="proposed")return undefined;const now=new Date().toISOString();
    if(decision==="reject"){const next={...item,status:"rejected" as const,resolvedAt:now};this.skillPromotions.set(id,next);return next;}
    const previous=[...this.skillPromotions.values()].find(x=>x.agentId===item.agentId&&x.skillId===item.skillId&&x.status==="active");if(previous)this.skillPromotions.set(previous.id,{...previous,status:"superseded"});
    const next={...item,status:"active" as const,...(previous?{previousPromotionId:previous.id}:{}),resolvedAt:now};this.skillPromotions.set(id,next);return next;
  }
  async rollbackSkillPromotion(id:string):Promise<SkillPromotion|undefined>{
    const item=this.skillPromotions.get(id);if(!item||item.status!=="active")return undefined;const next={...item,status:"rolled_back" as const,resolvedAt:new Date().toISOString()};this.skillPromotions.set(id,next);
    if(item.previousPromotionId){const previous=this.skillPromotions.get(item.previousPromotionId);if(previous?.status==="superseded")this.skillPromotions.set(previous.id,{...previous,status:"active"});}return next;
  }

  async checkHealth(){return{status:"degraded" as const,mode:"in-memory" as const,durable:false,migrationStatus:"not_applicable" as const,detail:"MemoryStore is available, but all runtime data is lost when the process restarts."};}

  async createSecurityAuditEvent(input:Omit<SecurityAuditEvent,"id"|"createdAt">):Promise<SecurityAuditEvent>{const event:SecurityAuditEvent={id:randomUUID(),...input,createdAt:new Date().toISOString()};this.securityAudit.unshift(event);if(this.securityAudit.length>5000)this.securityAudit.length=5000;return event;}
  async listSecurityAuditEvents(limit=100):Promise<SecurityAuditEvent[]>{return this.securityAudit.slice(0,Math.min(500,Math.max(1,limit)));}

  async reserveResourceUsage(input:CreateResourceUsageInput,maxMissionTokens:number):Promise<ResourceUsage|undefined>{
    const used=[...this.resourceUsage.values()].filter(x=>x.missionId===input.missionId).reduce((sum,x)=>sum+x.estimatedTokens,0);
    if(maxMissionTokens>0&&used+input.estimatedTokens>maxMissionTokens)return undefined;
    const item:ResourceUsage={id:randomUUID(),...input,status:"running",promptTokens:null,completionTokens:null,totalTokens:null,latencyMs:null,costUsd:null,createdAt:new Date().toISOString()};
    this.resourceUsage.set(item.id,item);return item;
  }
  async finishResourceUsage(id:string,patch:Partial<Pick<ResourceUsage,"status"|"promptTokens"|"completionTokens"|"totalTokens"|"estimatedTokens"|"latencyMs"|"costUsd"|"error">>):Promise<ResourceUsage|undefined>{
    const old=this.resourceUsage.get(id);if(!old)return undefined;const next={...old,...patch,completedAt:new Date().toISOString()};this.resourceUsage.set(id,next);return next;
  }
  async listResourceUsage(missionId?:string):Promise<ResourceUsage[]>{return [...this.resourceUsage.values()].filter(x=>!missionId||x.missionId===missionId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}

  async createAgentLesson(input:CreateAgentLessonInput):Promise<AgentLesson>{const old=[...this.agentLessons.values()].find(x=>x.missionId===input.missionId&&x.taskId===input.taskId&&x.lessonKey===input.lessonKey);if(old)return old;const item:AgentLesson={id:randomUUID(),...input,status:"pending",createdAt:new Date().toISOString()};this.agentLessons.set(item.id,item);return item;}
  async listAgentLessons(agentId?:string,status?:AgentLesson["status"],limit=100):Promise<AgentLesson[]>{return [...this.agentLessons.values()].filter(x=>(!agentId||x.agentId===agentId)&&(!status||x.status===status)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,Math.min(200,Math.max(1,limit)));}
  async reviewAgentLesson(id:string,status:"approved"|"rejected"):Promise<AgentLesson|undefined>{const old=this.agentLessons.get(id);if(!old||old.status!=="pending")return undefined;const item={...old,status,reviewedAt:new Date().toISOString()};this.agentLessons.set(id,item);return item;}
  async listMissions(): Promise<Mission[]> { return [...this.missions.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  async updateMission(id: string, patch: Partial<Mission>): Promise<Mission> {
    const current = this.missions.get(id);
    if (!current) throw new Error("Mission not found.");
    const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
    this.missions.set(id, next);
    return next;
  }
  async updateTask(missionId: string, taskId: string, patch: Partial<MissionTask>): Promise<Mission> {
    const mission = this.missions.get(missionId);
    if (!mission) throw new Error("Mission not found.");
    // Keep the read-modify-write section synchronous so concurrent agent updates
    // cannot overwrite each other's task state in the in-memory adapter.
    const tasks = mission.tasks.map((task) => task.id === taskId ? { ...task, ...patch } : task);
    const updated: Mission = { ...mission, tasks, updatedAt: new Date().toISOString() };
    this.missions.set(missionId, updated);
    return updated;
  }
}

import { env } from "../config/env.js";
import { PostgresStore } from "./postgres-store.js";

export const store = env.DATABASE_URL ? new PostgresStore(env.DATABASE_URL) : new MemoryStore();
