import type { AgentLesson, AgentDefinition } from "../domain/types.js";
const normalize = (value:string) => value.toLocaleLowerCase().replace(/[\u200c\s]+/g," ").trim();
const tokens = (value:string) => new Set((value.match(/[a-z][a-z0-9+#.-]{2,}|[\u0600-\u06ff]{3,}/giu) ?? []).map(normalize));
export function selectSharedLessons(target:AgentDefinition, ownLessons:AgentLesson[], approvedLessons:AgentLesson[], taskText:string, limit=5) {
 const query=tokens([taskText,...target.capabilities].join(" "));
 const ownIds=new Set(ownLessons.map(x=>x.id));
 return approvedLessons.filter(x=>x.agentId!==target.id&&!ownIds.has(x.id)).map(lesson=>{
  const corpus=tokens([lesson.lesson,lesson.evidence,...lesson.tags].join(" "));
  let hits=0;for(const token of query)if(corpus.has(token))hits++;
  const overlap=hits/Math.max(1,Math.min(query.size,8));
  const tagHits=lesson.tags.filter(tag=>query.has(normalize(tag))).length;
  return {lesson,score:Math.min(1,overlap+tagHits*0.12)};
 }).filter(x=>x.score>=0.12).sort((a,b)=>b.score-a.score||b.lesson.createdAt.localeCompare(a.lesson.createdAt)).slice(0,Math.max(0,Math.min(10,limit))).map(x=>({...x.lesson,relevance:Number(x.score.toFixed(3)),sourceAgentId:x.lesson.agentId}));
}
