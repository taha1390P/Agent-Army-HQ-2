import type { Mission, QualityReview } from "../domain/types.js";
import { AGENTS } from "../agents/registry.js";

export interface StrategyFinding { key:string; severity:"info"|"warning"|"critical"; evidence:string; recommendation:string; }
export function buildStrategyReview(mission:Mission, history:Mission[], reviews:QualityReview[]) {
 const tasks=mission.tasks;
 const terminal=tasks.filter(t=>t.status==="completed"||t.status==="failed");
 const failed=tasks.filter(t=>t.status==="failed");
 const completed=tasks.filter(t=>t.status==="completed");
 const missionReviews=reviews.filter(r=>r.missionId===mission.id);
 const avgQuality=missionReviews.length?Math.round(missionReviews.reduce((n,r)=>n+r.score,0)/missionReviews.length):null;
 const findings:StrategyFinding[]=[];
 if(failed.length) findings.push({key:"task_failures",severity:failed.length>1?"critical":"warning",evidence:`${failed.length} of ${tasks.length} tasks failed: ${failed.map(t=>t.title).join(", ")}.`,recommendation:"Review failure causes and dependency readiness; retry only after correcting the recorded cause."});
 if(avgQuality!==null&&avgQuality<70) findings.push({key:"quality_below_target",severity:"warning",evidence:`Mission average structural QA score: ${avgQuality}/100 across ${missionReviews.length} reviews.`,recommendation:"Narrow task scope, make acceptance criteria measurable, and require explicit assumptions and limitations."});
 const revised=tasks.filter(t=>(t.revisionCount??0)>0);
 if(revised.length) findings.push({key:"rework",severity:"info",evidence:`${revised.length} tasks needed ${revised.reduce((n,t)=>n+(t.revisionCount??0),0)} adaptive revisions.`,recommendation:"Split revised tasks into smaller deliverables and clarify acceptance criteria before execution."});
 const missingCriteria=tasks.filter(t=>!t.acceptanceCriteria?.length);
 if(missingCriteria.length) findings.push({key:"missing_acceptance_criteria",severity:"warning",evidence:`${missingCriteria.length} tasks have no explicit acceptance criteria.`,recommendation:"Add verifiable acceptance criteria during mission planning before assigning these tasks."});
 const agentPatterns=AGENTS.filter(a=>a.id!=="commander").map(agent=>{
  const agentTasks=history.flatMap(m=>m.tasks.filter(t=>t.agentId===agent.id&&(t.status==="completed"||t.status==="failed")));
  const successes=agentTasks.filter(t=>t.status==="completed").length;
  const agentReviews=reviews.filter(r=>r.agentId===agent.id);
  const average=agentReviews.length?Math.round(agentReviews.reduce((n,r)=>n+r.score,0)/agentReviews.length):null;
  return {agentId:agent.id,attempts:agentTasks.length,successRate:agentTasks.length?Math.round(successes/agentTasks.length*100):null,averageQuality:average};
 }).filter(x=>x.attempts>=3&&((x.successRate??100)<70||(x.averageQuality!==null&&x.averageQuality<70)));
 for(const p of agentPatterns) findings.push({key:"historical_agent_pattern",severity:"warning",evidence:`${p.agentId}: ${p.attempts} historical tasks, ${p.successRate}% success, QA average ${p.averageQuality??"not available"}.`,recommendation:"Reduce initial assignment scope for this role and add an independent review checkpoint; reassess after more evidence."});
 if(!findings.length) findings.push({key:"no_material_issue_detected",severity:"info",evidence:"No failure, low structural QA, rework, or missing acceptance-criteria signal was detected in available records.",recommendation:"Keep the current plan; continue collecting evidence before changing the strategy."});
 const sample=terminal.length+missionReviews.length;
 return {missionId:mission.id,generatedAt:new Date().toISOString(),outcome:{status:mission.status,totalTasks:tasks.length,completed:completed.length,failed:failed.length,unfinished:tasks.length-terminal.length,averageStructuralQuality:avgQuality},confidence:sample>=12?"high":sample>=5?"medium":"low",evidenceCount:sample,findings,agentPatterns,policy:"Recommendations are evidence-based suggestions only. No agent prompts, allocation rules, or mission records are modified automatically.",limitations:["Structural QA scores do not verify factual correctness.","Historical patterns are descriptive and may reflect task difficulty or sample bias.","No strategy change is applied without a separate human decision."]};
}
