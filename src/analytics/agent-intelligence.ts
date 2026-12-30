import { AGENTS } from "../agents/registry.js";
import type { AgentLesson, Mission, QualityReview } from "../domain/types.js";
import { buildAgentSpecialization } from "./specialization.js";

export type PerformanceTrend = "improving" | "declining" | "stable" | "insufficient";
export interface AgentIntelligenceProfile {
  agentId:string; title:string; completedTasks:number; failedTasks:number; attempts:number;
  averageQuality:number|null; recentAverageQuality:number|null; previousAverageQuality:number|null;
  trendDelta:number|null; trend:PerformanceTrend; adaptiveAdjustment:number;
  confidence:"none"|"low"|"medium"|"high"; approvedLessons:number; pendingLessons:number;
  strongestSkill:string|null; matchedSkills:string[]; recommendation:string;
}
const average=(values:number[])=>values.length?values.reduce((sum,value)=>sum+value,0)/values.length:null;

/** Conservative, explainable adaptation. A trend only changes allocation after 3 recent
 * and 3 prior QA observations; the adjustment is capped at +/-6 points. */
export function buildAgentIntelligence(missions:Mission[],reviews:QualityReview[],lessons:AgentLesson[]=[],objective=""){
  const specialization=buildAgentSpecialization(missions,reviews,objective);
  const skills=new Map(specialization.agents.map(agent=>[agent.agentId,agent]));
  const agents:AgentIntelligenceProfile[]=AGENTS.filter(agent=>agent.id!=="commander").map(agent=>{
    const tasks=missions.flatMap(mission=>mission.tasks.filter(task=>task.agentId===agent.id));
    const completedTasks=tasks.filter(task=>task.status==="completed").length;
    const failedTasks=tasks.filter(task=>task.status==="failed").length;
    const agentReviews=reviews.filter(review=>review.agentId===agent.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
    const recent=agentReviews.slice(0,3).map(x=>x.score);
    const previous=agentReviews.slice(3,6).map(x=>x.score);
    const recentAverageQuality=average(recent),previousAverageQuality=average(previous);
    const trendDelta=recent.length===3&&previous.length===3?Math.round((recentAverageQuality??0)-(previousAverageQuality??0)):null;
    const trend:PerformanceTrend=trendDelta===null?"insufficient":trendDelta>=5?"improving":trendDelta<=-5?"declining":"stable";
    const adaptiveAdjustment=trendDelta===null?0:Math.max(-6,Math.min(6,Math.round(trendDelta*0.15)));
    const evidenceCount=Math.max(completedTasks+failedTasks,agentReviews.length);
    const confidence:"none"|"low"|"medium"|"high"=evidenceCount===0?"none":evidenceCount>=10?"high":evidenceCount>=4?"medium":"low";
    const agentLessons=lessons.filter(lesson=>lesson.agentId===agent.id);
    const approvedLessons=agentLessons.filter(lesson=>lesson.status==="approved").length;
    const pendingLessons=agentLessons.filter(lesson=>lesson.status==="pending").length;
    const skill=skills.get(agent.id),matchedSkills=skill?.skills.filter(item=>item.objectiveMatch&&item.proficiency!==null).sort((a,b)=>(b.proficiency??0)-(a.proficiency??0))??[];
    const strongestSkill=skill?.strongestSkill??null;
    let recommendation="داده کافی برای تغییر وزن این ایجنت وجود ندارد؛ وزن خنثی حفظ می‌شود.";
    if(trend==="declining")recommendation="روند QA نزولی است؛ سهم این ایجنت در وظایف حساس کاهش یابد و خروجی‌ها بازبینی مستقل شوند.";
    else if(trend==="improving")recommendation="روند QA رو به بهبود است؛ افزایش محدود اولویت در وظایف مشابه قابل بررسی است.";
    else if(trend==="stable"&&confidence!=="low"&&confidence!=="none")recommendation="کیفیت نسبتاً پایدار است؛ تخصیص بر اساس تناسب مهارت و پوشش وظیفه ادامه یابد.";
    if(confidence==="low"||confidence==="none")recommendation+=" شواهد هنوز محدود است.";
    return{agentId:agent.id,title:agent.title,completedTasks,failedTasks,attempts:completedTasks+failedTasks,averageQuality:agentReviews.length?Math.round(agentReviews.reduce((sum,x)=>sum+x.score,0)/agentReviews.length):null,recentAverageQuality:recentAverageQuality===null?null:Math.round(recentAverageQuality),previousAverageQuality:previousAverageQuality===null?null:Math.round(previousAverageQuality),trendDelta,trend,adaptiveAdjustment,confidence,approvedLessons,pendingLessons,strongestSkill,matchedSkills:matchedSkills.slice(0,3).map(x=>x.name),recommendation};
  });
  agents.sort((a,b)=>b.adaptiveAdjustment-a.adaptiveAdjustment||b.attempts-a.attempts||a.agentId.localeCompare(b.agentId));
  return{generatedAt:new Date().toISOString(),policy:{name:"bounded_recent_quality_trend",minimumRecentReviews:3,minimumPreviousReviews:3,maximumAdjustment:6,lessonPolicy:"approved lessons are counted for audit only; lesson text does not change numeric trust"},agents};
}
