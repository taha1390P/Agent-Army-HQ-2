import type { AgentRecord, Mission, QualityReview } from "../domain/types.js";
import { allocateAgents } from "../orchestration/allocator.js";

type StrategyId = "balanced" | "quality_first" | "coverage_first" | "availability_first";
const strategies: Array<{id:StrategyId;name:string;description:string;weights:{relevance:number;performance:number;availability:number}}> = [
 {id:"balanced",name:"متعادل",description:"توازن بین تناسب تخصص، سابقه کیفیت و دسترس‌پذیری.",weights:{relevance:.55,performance:.30,availability:.15}},
 {id:"quality_first",name:"کیفیت‌محور",description:"اولویت بیشتر به سابقه اعتماد و کیفیت خروجی.",weights:{relevance:.25,performance:.65,availability:.10}},
 {id:"coverage_first",name:"پوشش تخصصی",description:"اولویت بیشتر به تطابق تخصص ایجنت با موضوع.",weights:{relevance:.75,performance:.15,availability:.10}},
 {id:"availability_first",name:"دسترس‌پذیری",description:"اولویت بیشتر به ایجنت‌های آزاد برای کاهش ازدحام.",weights:{relevance:.30,performance:.15,availability:.55}}
];
export function compareMissionStrategies(objective:string,agents:AgentRecord[],missions:Mission[],reviews:QualityReview[]){
 const baseline=allocateAgents(objective,agents,missions,reviews,"auto");
 const eligible=baseline.candidates.filter(x=>agents.some(a=>a.id===x.agentId&&a.status!=="disabled"));
 const taskByAgent=new Map<string,{completed:number;failed:number}>();
 for(const mission of missions)for(const task of mission.tasks){if(task.status!=="completed"&&task.status!=="failed")continue;const item=taskByAgent.get(task.agentId)??{completed:0,failed:0};if(task.status==="completed")item.completed++;else item.failed++;taskByAgent.set(task.agentId,item);}
 const reviewsByAgent=new Map<string,QualityReview[]>();
 for(const review of reviews){const items=reviewsByAgent.get(review.agentId)??[];items.push(review);reviewsByAgent.set(review.agentId,items);}
 const results=strategies.map(strategy=>{
  const ranked=eligible.map(candidate=>({...candidate,experimentScore:candidate.relevance*strategy.weights.relevance+candidate.performance*strategy.weights.performance+candidate.availability*strategy.weights.availability})).sort((a,b)=>b.experimentScore-a.experimentScore||a.agentId.localeCompare(b.agentId));
  let selected=ranked.filter(x=>x.relevance>=18).slice(0,6).map(x=>x.agentId);
  for(const item of ranked){if(selected.length>=3)break;if(!selected.includes(item.agentId))selected.push(item.agentId);}
  selected=selected.slice(0,6);
  const selectedRows=selected.map(id=>ranked.find(x=>x.agentId===id)!).filter(Boolean);
  const taskStats=selected.map(id=>taskByAgent.get(id)??{completed:0,failed:0});
  const attempts=taskStats.reduce((n,x)=>n+x.completed+x.failed,0),completed=taskStats.reduce((n,x)=>n+x.completed,0);
  const agentReviews=selected.flatMap(id=>reviewsByAgent.get(id)??[]);
  const historicalSuccessRate=attempts?Math.round(completed/attempts*100):null;
  const averageStructuralQuality=agentReviews.length?Math.round(agentReviews.reduce((n,x)=>n+x.score,0)/agentReviews.length):null;
  const relevance=selectedRows.length?Math.round(selectedRows.reduce((n,x)=>n+x.relevance,0)/selectedRows.length):0;
  const weightedScore=selectedRows.length?Math.round(selectedRows.reduce((n,x)=>n+x.experimentScore,0)/selectedRows.length):0;
  const confidence=attempts+agentReviews.length>=12?"high":attempts+agentReviews.length>=5?"medium":"low";
  return {id:strategy.id,name:strategy.name,description:strategy.description,weights:strategy.weights,selectedAgents:selected,estimatedScore:Math.min(100,Math.max(0,weightedScore)),specialtyFit:relevance,historicalSuccessRate,averageStructuralQuality,evidenceCount:attempts+agentReviews.length,confidence,tradeoff:strategy.id==="quality_first"?"ممکن است پوشش تخصصی موضوع را فدای سابقه بهتر کند.":strategy.id==="coverage_first"?"ممکن است ایجنت‌های کم‌سابقه‌تری را انتخاب کند.":strategy.id==="availability_first"?"ممکن است کیفیت سابقه‌دار را فدای سرعت دسترسی کند.":"توازن عمومی؛ لزوماً بهترین گزینه برای هر مأموریت نیست."};
 });
 const ranked=[...results].sort((a,b)=>b.estimatedScore-a.estimatedScore||b.specialtyFit-a.specialtyFit);
 return {objective,generatedAt:new Date().toISOString(),method:"offline_weighted_scenario",recommended:ranked[0]?.id??null,strategies:results,baseline:{currentAllocatorSelection:baseline.agentIds,evaluatedAgents:eligible.length},interpretation:"امتیاز تخمینی سناریو بر پایه تناسب تخصص، اعتماد/عملکرد تعدیل‌شده و دسترس‌پذیری است. این خروجی آزمایش A/B واقعی یا پیش‌بینی تضمینی نتیجه نیست.",limitations:["استراتژی‌ها روی مأموریت‌های گذشته به‌صورت علّی آزمایش نشده‌اند.","سوابق موفقیت و QA به‌تنهایی دشواری وظایف را تعدیل نمی‌کنند.","امتیاز QA ساختاری است و صحت واقعی محتوا را اثبات نمی‌کند.","برای اعتبارسنجی علّی، اجرای آزمایشی کنترل‌شده و ثبت هزینه/زمان واقعی لازم است."]};
}
