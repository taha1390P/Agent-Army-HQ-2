export type AgentStatus = "idle" | "working" | "disabled";
export type MissionStatus = "queued" | "running" | "completed" | "failed";
export type TaskStatus = "queued" | "running" | "completed" | "failed";

export interface AgentDefinition {
  id: string;
  name: string;
  title: string;
  description: string;
  capabilities: string[];
  systemPrompt: string;
}

export interface AgentRecord extends AgentDefinition {
  status: AgentStatus;
}

export interface MissionTaskPlan { agentId:string; title:string; brief:string; acceptanceCriteria:string[]; dependsOn:string[]; }

export interface MissionTask {
  id: string;
  agentId: string;
  title: string;
  status: TaskStatus;
  output?: string | undefined;
  error?: string | undefined;
  startedAt?: string | undefined;
  finishedAt?: string | undefined;
  assignmentScore?: number;
  assignmentReason?: string;
  taskBrief?: string;
  acceptanceCriteria?: string[];
  dependencyIds?: string[];
  revisionCount?: number;
}

export interface AgentAssignment { score?: number; reason: string; }

export interface Mission {
  id: string;
  objective: string;
  status: MissionStatus;
  createdAt: string;
  updatedAt: string;
  tasks: MissionTask[];
  summary?: string;
  error?: string;
  executionMode: "live" | "mock" | "not_configured";
  strategyVersionId?: string;
  strategyExperimentId?:string;
  strategyExperimentArm?:"control"|"treatment";
  strategyExperimentKey?:StrategyKey;
}

export interface MissionDebateEntry { agentId:string; response:string; }
export interface MissionDebate { id:string; missionId:string; topic:string; participants:string[]; proposals:MissionDebateEntry[]; critiques:MissionDebateEntry[]; decision:string; confidence:number; dissent:string[]; createdAt:string; }

export interface MissionEvent {
  id: string;
  missionId: string;
  type: "mission.created" | "mission.started" | "task.started" | "task.completed" | "task.failed" | "mission.adaptation" | "mission.debate" | "mission.completed" | "mission.failed";
  message: string;
  agentId?: string;
  taskId?: string;
  createdAt: string;
}

export interface CreateMissionInput {
  objective: string;
  agentIds?: string[];
}

export interface MissionJob {
  id: string;
  missionId: string;
  status: "queued" | "running" | "completed" | "failed";
  attempts: number;
  maxAttempts: number;
  availableAt: string;
  lockedAt?: string;
  lockedBy?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentMemory {
  id: string;
  scope: "agent" | "shared";
  scopeId: string;
  key: string;
  content: string;
  importance: number;
  createdAt: string;
  updatedAt: string;
}

export interface SaveMemoryInput {
  scope: "agent" | "shared";
  scopeId: string;
  key: string;
  content: string;
  importance?: number;
}


export type ToolRisk = "low" | "medium" | "high" | "critical";
export type ToolApprovalStatus = "pending" | "approved" | "rejected" | "expired" | "executed";
export interface ToolApproval {
  id: string;
  toolId: string;
  requestedByAgentId: string;
  title: string;
  payloadSummary: string;
  risk: ToolRisk;
  status: ToolApprovalStatus;
  decisionNote?: string;
  createdAt: string;
  updatedAt: string;
}
export interface CreateToolApprovalInput {
  toolId: string;
  requestedByAgentId: string;
  title: string;
  payloadSummary: string;
  risk: ToolRisk;
}


export type AgentMessageKind = "handoff" | "question" | "review" | "response" | "broadcast";
export type AgentMessageStatus = "sent" | "read" | "resolved";
export interface AgentMessage {
  id: string;
  missionId?: string | undefined;
  senderAgentId: string;
  recipientAgentId: string;
  kind: AgentMessageKind;
  subject: string;
  content: string;
  status: AgentMessageStatus;
  createdAt: string;
  updatedAt: string;
}
export interface CreateAgentMessageInput {
  missionId?: string | undefined;
  senderAgentId: string;
  recipientAgentId: string;
  kind: AgentMessageKind;
  subject: string;
  content: string;
}

export type QualityVerdict = "pass" | "revise" | "fail";
export interface QualityReview {
  id: string;
  missionId: string;
  taskId: string;
  agentId: string;
  score: number;
  verdict: QualityVerdict;
  flags: string[];
  summary: string;
  createdAt: string;
}

export type AgentLessonStatus = "pending" | "approved" | "rejected";
export interface AgentLesson { id:string; agentId:string; missionId:string; taskId:string; lessonKey:string; category:"quality"|"workflow"|"reliability"; lesson:string; evidence:string; tags:string[]; status:AgentLessonStatus; createdAt:string; reviewedAt?:string; }
export interface CreateAgentLessonInput { agentId:string; missionId:string; taskId:string; lessonKey:string; category:AgentLesson["category"]; lesson:string; evidence:string; tags:string[]; }

export type StrategyKey = "balanced" | "quality_first" | "coverage_first" | "availability_first";
export interface StrategyVersion { id:string; key:StrategyKey; name:string; version:number; status:"draft"|"active"|"archived"; createdAt:string; activatedAt?:string; }
export interface StrategyRun { id:string; missionId:string; strategyVersionId:string; status:"completed"|"failed"; durationMs:number; completedTasks:number; failedTasks:number; averageStructuralQuality:number|null; outputCharacters:number; estimatedTokens:number; actualCostUsd:number|null; createdAt:string; }

export interface StrategyExperiment { id:string; name:string; controlKey:StrategyKey; treatmentKey:StrategyKey; status:"draft"|"running"|"paused"|"completed"; minSamplesPerArm:number; maxSamplesPerArm:number; createdAt:string; startedAt?:string; completedAt?:string; }
export interface StrategyExperimentRun { id:string; experimentId:string; missionId:string; arm:"control"|"treatment"; strategyKey:StrategyKey; status:"completed"|"failed"; durationMs:number; completedTasks:number; failedTasks:number; averageStructuralQuality:number|null; estimatedTokens:number; actualCostUsd:number|null; createdAt:string; }

export type StrategyEvolutionPolicy = "recommend_only"|"guarded_auto";
export interface StrategyEvolutionEvidence { winnerArm:"control"|"treatment"; controlSamples:number; treatmentSamples:number; controlSuccessRate:number|null; treatmentSuccessRate:number|null; controlAverageQuality:number|null; treatmentAverageQuality:number|null; controlAverageDurationMs:number|null; treatmentAverageDurationMs:number|null; decision:string; }
export interface StrategyEvolutionProposal { id:string; experimentId:string; strategyVersionId:string; recommendedKey:StrategyKey; previousStrategyVersionId?:string; status:"recommended"|"auto_activated"|"activated"|"rejected"; reason:string; evidence:StrategyEvolutionEvidence; createdAt:string; resolvedAt?:string; }


export type SkillPromotionStatus = "proposed"|"active"|"rejected"|"rolled_back"|"superseded";
export interface SkillPromotionEvidence { reviewCount:number; missionCount:number; averageQuality:number; passRate:number; scoreDeviation:number; confidence:string; }
export interface SkillPromotion { id:string; agentId:string; skillId:string; skillName:string; status:SkillPromotionStatus; reason:string; evidence:SkillPromotionEvidence; previousPromotionId?:string; createdAt:string; resolvedAt?:string; }

export interface ResourceUsage {
 id:string; missionId:string; taskId:string; agentId:string; provider:"openai-compatible"|"mock"; model:string;
 status:"running"|"completed"|"failed"; promptTokens:number|null; completionTokens:number|null; totalTokens:number|null;
 estimatedTokens:number; latencyMs:number|null; costUsd:number|null; error?:string; createdAt:string; completedAt?:string;
}
export interface CreateResourceUsageInput { missionId:string; taskId:string; agentId:string; provider:"openai-compatible"|"mock"; model:string; estimatedTokens:number; }

export type SecurityRole="admin"|"read_only"|"agent"|"anonymous";
export interface SecurityActor { role:SecurityRole; id:string; }
export interface SecurityAuditEvent { id:string; actorRole:SecurityRole; actorId:string; method:string; path:string; statusCode:number; ip:string; createdAt:string; }
