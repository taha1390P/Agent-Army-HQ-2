import { AGENTS } from "../agents/registry.js";
import type { Mission, QualityReview } from "../domain/types.js";
import { catalog } from "./specialization.js";
export type SkillAssessmentStatus = "unverified" | "insufficient_evidence" | "developing" | "validated" | "needs_review";
const normalize=(value:string)=>value.toLocaleLowerCase().replace(/[\\u200c\\s]+/g," ").trim();
const matches=(text:string,terms:string[])=>terms.some(term=>normalize(text).includes(normalize(term)));
export function buildAgentSkillAssessments(missions:Mission[],reviews:QualityReview[],agentId?:string){
 const agents=AGENTS.filter(agent=>agent.id!=="commander"&&(!agentId||agent.id===agentId)).map(agent=>{
  const tasks=missions.flatMap(mission=>mission.tasks.filter(task=>task.agentId===agent.id&&(task.status==="completed"||task.status==="failed")).map(task=>({mission,task})));
  const skills=(catalog[agent.id]??[]).map(def=>{
   const linked=tasks.filter(({task})=>matches([task.title,task.taskBrief??""].join(" "),def.terms));
   const byTask=new Map<string,QualityReview>();
   for(const review of reviews.filter(item=>item.agentId===agent.id)){
    if(linked.some(({task})=>task.id===review.taskId)){const prior=byTask.get(review.taskId);if(!prior||prior.createdAt<review.createdAt)byTask.set(review.taskId,review);}
   }
   const evidence=[...byTask.values()].sort((a,b)=>a.createdAt.localeCompare(b.createdAt)),scores=evidence.map(item=>item.score),count=scores.length;
   const average=count?Math.round(scores.reduce((sum,value)=>sum+value,0)/count):null;
   const passCount=evidence.filter(item=>item.verdict==="pass").length,passRate=count?Math.round(passCount/count*100):null;
   const deviation=count>1?Math.sqrt(scores.reduce((sum,value)=>sum+Math.pow(value-(average??0),2),0)/(count-1)):null;
   const missionCount=new Set(evidence.map(item=>item.missionId)).size;
   const completed=evidence.filter(item=>linked.some(({task})=>task.id===item.taskId&&task.status==="completed")).length;
   const failed=evidence.filter(item=>linked.some(({task})=>task.id===item.taskId&&task.status==="failed")).length;
   const validated=count>=5&&missionCount>=3&&average!==null&&average>=80&&passRate!==null&&passRate>=80&&deviation!==null&&deviation<=18;
   const needsReview=count>=3&&((average??100)<60||(passRate??100)<50);
   const status:SkillAssessmentStatus=validated?"validated":needsReview?"needs_review":count===0?(linked.length?"insufficient_evidence":"unverified"):count<3||missionCount<2?"insufficient_evidence":"developing";
   const confidence=count>=8&&missionCount>=4?"high":count>=4&&missionCount>=2?"medium":count?"low":"none";
   return{skillId:def.id,skillName:def.name,status,confidence,reviewCount:count,missionCount,averageQuality:average,passRate,scoreDeviation:deviation===null?null:Math.round(deviation),completedTasks:completed,failedTasks:failed,requiredReviews:5,requiredMissions:3,reason:validated?"Repeated high-quality passes across multiple missions with consistent scores.":needsReview?"Evidence shows weak average quality or pass rate; human review and targeted practice are recommended.":count===0?"No linked independent QA reviews are available yet.":count<5||missionCount<3?"More independently reviewed samples across separate missions are required before validation.":"Evidence exists, but quality or consistency thresholds for validation are not yet met."};
  });
  return{agentId:agent.id,title:agent.title,skills,validatedSkills:skills.filter(x=>x.status==="validated").length,needsReview:skills.filter(x=>x.status==="needs_review").length,unverified:skills.filter(x=>x.status==="unverified"||x.status==="insufficient_evidence").length};
 });
 return{generatedAt:new Date().toISOString(),mode:"evidence_assessment_only" as const,policy:{minimumIndependentReviews:5,minimumDistinctMissions:3,minimumAverageQuality:80,minimumPassRate:80,maximumScoreDeviation:18,automaticPromotion:false,limitations:["Assessment uses linked structural QA reviews, not independent factual verification.","Task difficulty is not normalized; reviewer independence and score calibration are not statistically established.","A validated status is an evidence threshold, not a guarantee of future performance."]},summary:{agents:agents.length,validatedSkills:agents.reduce((sum,item)=>sum+item.validatedSkills,0),skillsNeedingReview:agents.reduce((sum,item)=>sum+item.needsReview,0),unverifiedSkills:agents.reduce((sum,item)=>sum+item.unverified,0)},agents};
}
