import { AGENTS } from "../agents/registry.js";
import type { Mission, QualityReview } from "../domain/types.js";

export interface AgentPerformance {
  agentId: string;
  title: string;
  completedTasks: number;
  failedTasks: number;
  successRate: number;
  reviews: number;
  averageQuality: number | null;
  passRate: number | null;
  performanceIndex: number | null;
  confidence: "low" | "medium" | "high";
  recommendation: string;
  recentScores: number[];
}

export function buildPerformanceAnalytics(missions: Mission[], reviews: QualityReview[]) {
  const agents: AgentPerformance[] = AGENTS.filter(agent => agent.id !== "commander").map(agent => {
    const tasks = missions.flatMap(mission => mission.tasks.filter(task => task.agentId === agent.id));
    const completedTasks = tasks.filter(task => task.status === "completed").length;
    const failedTasks = tasks.filter(task => task.status === "failed").length;
    const attempts = completedTasks + failedTasks;
    const successRate = attempts ? Math.round(completedTasks / attempts * 100) : 0;
    const agentReviews = reviews.filter(review => review.agentId === agent.id);
    const averageQuality = agentReviews.length ? Math.round(agentReviews.reduce((sum, review) => sum + review.score, 0) / agentReviews.length) : null;
    const passRate = agentReviews.length ? Math.round(agentReviews.filter(review => review.verdict === "pass").length / agentReviews.length * 100) : null;
    const performanceIndex = averageQuality === null ? (attempts ? Math.round(successRate * 0.6) : null) : Math.round(averageQuality * 0.7 + successRate * 0.3);
    const confidence = agentReviews.length >= 10 ? "high" : agentReviews.length >= 4 ? "medium" : "low";
    let recommendation = "هنوز داده کافی برای ارزیابی وجود ندارد.";
    if (agentReviews.length >= 2 || attempts >= 3) {
      if ((averageQuality !== null && averageQuality < 60) || (attempts >= 3 && successRate < 60)) recommendation = "نیازمند بازبینی وظایف و دستورالعمل‌ها.";
      else if (averageQuality !== null && averageQuality >= 80 && successRate >= 80) recommendation = "عملکرد پایدار؛ گزینه مناسب برای وظایف مشابه.";
      else recommendation = "عملکرد متوسط؛ پیش از واگذاری وظیفه حساس، خروجی بررسی شود.";
    }
    return {
      agentId: agent.id, title: agent.title, completedTasks, failedTasks, successRate,
      reviews: agentReviews.length, averageQuality, passRate, performanceIndex,
      confidence, recommendation,
      recentScores: agentReviews.slice(0, 5).map(review => review.score)
    };
  });
  agents.sort((a, b) => (b.performanceIndex ?? -1) - (a.performanceIndex ?? -1) || b.reviews - a.reviews);
  const completedMissions = missions.filter(mission => mission.status === "completed").length;
  const failedMissions = missions.filter(mission => mission.status === "failed").length;
  const scores = reviews.map(review => review.score);
  return {
    generatedAt: new Date().toISOString(),
    overview: {
      missions: missions.length, completedMissions, failedMissions,
      tasks: missions.reduce((sum, mission) => sum + mission.tasks.length, 0),
      qualityReviews: reviews.length,
      averageQuality: scores.length ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length) : null
    },
    agents
  };
}
