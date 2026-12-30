import type { Mission, MissionTask, QualityReview } from "../domain/types.js";
export type AdaptiveActionType = "retry" | "revise" | "unblock" | "refresh";
export interface AdaptiveAction { taskId:string; agentId:string; title:string; action:AdaptiveActionType; reason:string; nextRevisionCount:number; }
const BLOCKED_PREFIX="Blocked because prerequisite task";
export function planAdaptiveActions(mission:Mission,reviews:QualityReview[],maxRevisions=1):AdaptiveAction[]{
 const latest=new Map<string,QualityReview>();for(const review of [...reviews].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)))if(!latest.has(review.taskId))latest.set(review.taskId,review);
 const actions:AdaptiveAction[]=[];const retryIds=new Set<string>();const revisedIds=new Set<string>();
 for(const task of mission.tasks.filter(t=>t.agentId!=="commander")){
  const revisions=task.revisionCount??0,review=latest.get(task.id);
  if(task.status==="failed"&&!(task.error??"").startsWith(BLOCKED_PREFIX)&&revisions<maxRevisions){retryIds.add(task.id);actions.push({taskId:task.id,agentId:task.agentId,title:task.title,action:"retry",reason:"The task failed; one bounded recovery attempt is available.",nextRevisionCount:revisions+1});}
  else if(task.status==="completed"&&review&&(review.verdict==="fail"||review.score<60)&&revisions<maxRevisions){revisedIds.add(task.id);actions.push({taskId:task.id,agentId:task.agentId,title:task.title,action:"revise",reason:"Latest structural QA score is "+review.score+"/100 ("+review.verdict+"); revise the report against its acceptance criteria.",nextRevisionCount:revisions+1});}
 }
 for(const task of mission.tasks.filter(t=>t.agentId!=="commander"&&t.status==="failed"&&(t.error??"").startsWith(BLOCKED_PREFIX))){
  if((task.dependencyIds??[]).some(id=>retryIds.has(id)||revisedIds.has(id)))actions.push({taskId:task.id,agentId:task.agentId,title:task.title,action:"unblock",reason:"A prerequisite is being recovered; release this dependent task back to the scheduler.",nextRevisionCount:task.revisionCount??0});
 }
 const byId=new Map(mission.tasks.map(t=>[t.id,t]));const descendants=new Set<string>();const queue=[...revisedIds];
 while(queue.length){const parent=queue.shift()!;for(const task of mission.tasks){if((task.dependencyIds??[]).includes(parent)&&!descendants.has(task.id)){descendants.add(task.id);queue.push(task.id);}}}
 for(const id of descendants){const task=byId.get(id);if(task&&task.agentId!=="commander"&&task.status==="completed"&&!actions.some(a=>a.taskId===id))actions.push({taskId:id,agentId:task.agentId,title:task.title,action:"refresh",reason:"An upstream task is being revised; refresh this completed dependent task using the updated result.",nextRevisionCount:task.revisionCount??0});}
 return actions;
}
export async function applyAdaptiveActions(mission:Mission,actions:AdaptiveAction[],updateTask:(missionId:string,taskId:string,patch:Partial<MissionTask>)=>Promise<unknown>,addEvent:(missionId:string,event:{type:"mission.adaptation";message:string;agentId?:string;taskId?:string})=>Promise<void>):Promise<void>{
 for(const action of actions){const task=mission.tasks.find(t=>t.id===action.taskId);if(!task)continue;
  const prefix=action.action==="revise"?"Revise your previous report.":action.action==="retry"?"Your previous attempt failed. Reassess the task and try a different approach.":action.action==="refresh"?"An upstream result changed. Re-evaluate this task using the updated prerequisite output.":"A prerequisite is being recovered. Resume this task when its dependencies are complete.";
  const prior=task.taskBrief??"Complete your specialist assignment.";
  await updateTask(mission.id,task.id,{status:"queued",output:undefined,error:undefined,startedAt:undefined,finishedAt:undefined,revisionCount:action.nextRevisionCount,taskBrief:(prior+"\n\nAdaptive controller instruction: "+prefix+" Reason: "+action.reason).slice(0,5000)});
  await addEvent(mission.id,{type:"mission.adaptation",agentId:action.agentId,taskId:action.taskId,message:"Adaptive control: "+action.action+" for "+action.title+". "+action.reason});
 }
}
