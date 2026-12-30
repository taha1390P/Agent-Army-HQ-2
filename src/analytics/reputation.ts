import { AGENTS } from "../agents/registry.js";
import type { Mission, QualityReview } from "../domain/types.js";

export type ReputationConfidence = "none" | "low" | "medium" | "high";
export type ReputationStatus = "unrated" | "developing" | "low-trust" | "trusted" | "steady";

export interface AgentReputation {
  agentId: string;
  title: string;
  completedTasks: number;
  failedTasks: number;
  attempts: number;
  successRate: number | null;
  reviews: number;
  averageQuality: number | null;
  rawScore: number | null;
  trustScore: number | null;
  evidenceCount: number;
  confidence: ReputationConfidence;
  status: ReputationStatus;
  recommendation: string;
  lastActivityAt: string | null;
}

/** Trust uses QA (70%) and task outcomes (30%); without QA, task outcomes alone.
 * A four-observation neutral prior limits small-sample swings. Debate confidence,
 * agreement, and majority votes are not evidence of correctness.
 */
export function buildAgentReputation(missions: Mission[], reviews: QualityReview[]) {
  const agents: AgentReputation[] = AGENTS.filter(agent => agent.id !== "commander").map(agent => {
    const tasks = missions.flatMap(mission => mission.tasks.filter(task => task.agentId === agent.id));
    const completed = tasks.filter(task => task.status === "completed");
    const failed = tasks.filter(task => task.status === "failed");
    const attempts = completed.length + failed.length;
    const agentReviews = reviews.filter(review => review.agentId === agent.id);
    const successRate = attempts ? Math.round(completed.length / attempts * 100) : null;
    const averageQuality = agentReviews.length ? Math.round(agentReviews.reduce((sum, review) => sum + review.score, 0) / agentReviews.length) : null;
    const evidenceCount = Math.max(attempts, agentReviews.length);
    const rawScore = averageQuality !== null
      ? (successRate === null ? averageQuality : averageQuality * 0.7 + successRate * 0.3)
      : successRate;
    const trustScore = rawScore === null ? null : Math.round((rawScore * evidenceCount + 50 * 4) / (evidenceCount + 4));
    const confidence: ReputationConfidence = evidenceCount === 0 ? "none" : evidenceCount >= 10 ? "high" : evidenceCount >= 4 ? "medium" : "low";
    let status: ReputationStatus = "unrated";
    let recommendation = "هنوز سابقهٔ کافی برای ارزیابی وجود ندارد؛ این ایجنت بدون امتیاز اعتماد باقی می‌ماند.";
    if (trustScore !== null) {
      if (evidenceCount < 4) {
        status = "developing";
        recommendation = "نمونه‌ها کم هستند؛ برای تصمیم‌های حساس به ارزیابی انسانی نیاز دارد.";
      } else if (trustScore < 45) {
        status = "low-trust";
        recommendation = "اعتماد پایین بر اساس نتایج ثبت‌شده؛ وظایف حساس را با بازبینی مستقل واگذار کنید.";
      } else if (trustScore >= 75) {
        status = "trusted";
        recommendation = "سابقهٔ مثبت؛ گزینهٔ مناسب‌تری برای وظایف مشابه، با حفظ کنترل کیفیت.";
      } else {
        status = "steady";
        recommendation = "عملکرد قابل‌استفاده اما نه ممتاز؛ بازبینی خروجی همچنان توصیه می‌شود.";
      }
    }
    const activityDates = [...tasks.map(task => task.finishedAt ?? task.startedAt), ...agentReviews.map(review => review.createdAt)]
      .filter((value): value is string => Boolean(value)).sort();
    return {
      agentId: agent.id, title: agent.title, completedTasks: completed.length, failedTasks: failed.length, attempts,
      successRate, reviews: agentReviews.length, averageQuality,
      rawScore: rawScore === null ? null : Math.round(rawScore), trustScore, evidenceCount, confidence, status,
      recommendation, lastActivityAt: activityDates.at(-1) ?? null
    };
  });
  agents.sort((a, b) => {
    if (a.trustScore === null && b.trustScore !== null) return 1;
    if (a.trustScore !== null && b.trustScore === null) return -1;
    return (b.trustScore ?? -1) - (a.trustScore ?? -1) || b.evidenceCount - a.evidenceCount || a.agentId.localeCompare(b.agentId);
  });
  return { generatedAt: new Date().toISOString(), agents };
}
