import { AGENTS } from "../agents/registry.js";
import type { AgentLesson, Mission, QualityReview } from "../domain/types.js";
import { buildAgentSpecialization } from "./specialization.js";

export type DevelopmentAction = "collect_evidence" | "targeted_practice" | "maintain";
export interface SkillDevelopmentItem {
  skillId:string; skillName:string; action:DevelopmentAction; priority:"high"|"medium"|"low";
  proficiency:number|null; evidenceCount:number; confidence:string; qualityGap:number|null;
  practiceObjective:string; exercise:string; validationCriteria:string[];
  approvedLessonCount:number; rationale:string;
}
const exerciseFor=(name:string,agentTitle:string)=>({
  practiceObjective:"Improve "+name+" through a bounded, reviewable exercise.",
  exercise:"Create a small "+name+" deliverable for a realistic "+agentTitle+" task. State assumptions, show the key decisions, include one alternative, and self-check the result against the acceptance criteria.",
  validationCriteria:["Deliverable directly addresses the assigned skill.","Reasoning and assumptions are explicit.","At least one relevant alternative or edge case is considered.","An independent QA review scores the output and records actionable feedback."]
});

/** Produces recommendations only. It never launches missions, rewrites prompts, or upgrades skill status. */
export function buildAgentDevelopment(missions:Mission[],reviews:QualityReview[],lessons:AgentLesson[]=[],agentId?:string){
 const specializations=buildAgentSpecialization(missions,reviews).agents.filter(agent=>!agentId||agent.agentId===agentId);
 const agents=specializations.map(agent=>{
  const items:SkillDevelopmentItem[]=agent.skills.map(skill=>{
   const linkedLessons=lessons.filter(lesson=>lesson.agentId===agent.agentId&&lesson.status==="approved"&&(lesson.tags.includes(skill.id)||lesson.tags.some(tag=>tag.toLocaleLowerCase().includes(skill.id))||lesson.lesson.toLocaleLowerCase().includes(skill.name.toLocaleLowerCase())));
   let action:DevelopmentAction,priority:"high"|"medium"|"low",rationale:string;
   if(skill.proficiency===null||skill.evidenceCount<2){
    action="collect_evidence";priority="low";rationale="هنوز شواهد کافی برای تشخیص ضعف یا اثبات مهارت وجود ندارد؛ ابتدا باید نمونه‌کار قابل ارزیابی جمع شود.";
   }else if(skill.proficiency<60||skill.failedTasks>0&&skill.averageQuality!==null&&skill.averageQuality<75){
    action="targeted_practice";priority=skill.proficiency<45?"high":"medium";rationale="شواهد فعلی نشان‌دهنده شکاف عملکرد است؛ تمرین محدود و ارزیابی مستقل پیشنهاد می‌شود.";
   }else if(skill.proficiency<75){
    action="targeted_practice";priority="low";rationale="مهارت در حال شکل‌گیری است؛ تمرین هدفمند می‌تواند ثبات عملکرد را افزایش دهد.";
   }else{
    action="maintain";priority="low";rationale="شواهد فعلی نشانه ضعف جدی ندارد؛ حفظ کیفیت و جمع‌آوری نمونه‌های بیشتر کافی است.";
   }
   const exercise=exerciseFor(skill.name,agent.title);
   return{skillId:skill.id,skillName:skill.name,action,priority,proficiency:skill.proficiency,evidenceCount:skill.evidenceCount,confidence:skill.confidence,qualityGap:skill.proficiency===null?null:100-skill.proficiency,practiceObjective:exercise.practiceObjective,exercise:exercise.exercise,validationCriteria:exercise.validationCriteria,approvedLessonCount:linkedLessons.length,rationale};
  });
  const practiceCount=items.filter(x=>x.action==="targeted_practice").length,unverifiedCount=items.filter(x=>x.action==="collect_evidence").length;
  return{agentId:agent.agentId,title:agent.title,overallStatus:practiceCount?"practice_recommended":unverifiedCount?"evidence_needed":"maintain",evidenceCount:agent.evidenceCount,skills:items,prioritySkills:items.filter(x=>x.action==="targeted_practice").sort((a,b)=>a.priority==="high"?-1:b.priority==="high"?1:(a.proficiency??100)-(b.proficiency??100)).slice(0,3)};
 });
 return{generatedAt:new Date().toISOString(),mode:"recommendation_only" as const,policy:{minimumEvidenceForGap:2,automaticTraining:false,automaticSkillPromotion:false,independentQaRequired:true,limitations:["Practice exercises are recommendations, not executed missions.","Skill status remains evidence-driven and is not changed by this endpoint.","A weak score may reflect task difficulty or noisy QA; human review remains appropriate."]},summary:{agents:agents.length,practiceRecommended:agents.filter(x=>x.overallStatus==="practice_recommended").length,needEvidence:agents.filter(x=>x.overallStatus==="evidence_needed").length},agents};
}
