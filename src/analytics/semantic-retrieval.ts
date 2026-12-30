import type { AgentMemory, Mission } from "../domain/types.js";
const aliases: Record<string,string[]> = {
  security:["امنیت","امنیتی","auth","authentication","authorization","vulnerability","threat"],
  امنيت:["security","امنیت","احراز","دسترسی"],
  امنیت:["security","امنیتی","auth","authentication","authorization","احراز","هویت"],
  احراز:["authentication","auth","identity","امنیت","هویت"],
  هویت:["identity","authentication","auth","احراز"],
  bug:["باگ","خطا","اشکال","defect","issue"],
  باگ:["bug","error","defect","خطا"],
  performance:["کارایی","بهره وری","سرعت","optimization","بهینه سازی"],
  کارایی:["performance","optimization","سرعت"],
  database:["پایگاه داده","دیتابیس","postgres","sql","ذخیره سازی"],
  پایگاه:["database","دیتابیس","postgres","sql"],
  test:["تست","آزمون","testing","qa","quality"],
  تست:["test","testing","qa","quality","آزمون"],
  deploy:["استقرار","انتشار","deployment","release"],
  استقرار:["deploy","deployment","release"],
  research:["پژوهش","تحقیق","بررسی","analysis"],
  پژوهش:["research","تحقیق","analysis"],
  image:["تصویر","عکس","گرافیک","visual"],
  تصویر:["image","عکس","visual"],
  video:["ویدئو","ویدیو","کلیپ"],
  ویدئو:["video","ویدیو","کلیپ"],
  memory:["حافظه","دانش","knowledge","retrieval"],
  حافظه:["memory","knowledge","retrieval"]
};
const stop=new Set(["the","and","for","with","from","this","that","about","into","using","برای","درباره","برای","این","آن","های","یک","از","به","در","با","که","را","و","یا"]);
const normalize=(value:string)=>value.toLocaleLowerCase().replace(/[\u200c\s]+/g," ").trim();
const terms=(value:string)=>new Set((value.match(/[a-z][a-z0-9+#.-]{1,}|[\u0600-\u06ff]{2,}/giu)??[]).map(normalize).filter(x=>!stop.has(x)));
function expand(query:Set<string>){const result=new Set(query);for(const token of query)for(const alt of aliases[token]??[])result.add(normalize(alt));return result;}
function score(query:Set<string>,text:string,importance=3){const doc=terms(text),expanded=expand(query);let hits=0,exact=0;for(const token of query)if(doc.has(token))exact++;for(const token of expanded)if(doc.has(token))hits++;const coverage=hits/Math.max(1,expanded.size);const exactRatio=exact/Math.max(1,query.size);const phrase=normalize(text).includes([...query].join(" "))?0.12:0;return Math.min(1,coverage*0.72+exactRatio*0.2+phrase+(importance-1)*0.02);}
export interface RetrievalItem { id:string; source:"memory"|"mission"; title:string; content:string; score:number; importance?:number; agentId?:string; missionId?:string; createdAt:string; evidence:"stored_memory"|"completed_task_report"; }
export function retrieveKnowledge(queryText:string,memories:AgentMemory[],missions:Mission[],limit=8):{results:RetrievalItem[];method:string;disclaimer:string}{
 const query=terms(queryText);if(!query.size)return{results:[],method:"hybrid-lexical-v1",disclaimer:"Lexical and bilingual concept expansion; no embedding model is configured."};
 const results:RetrievalItem[]=[];
 for(const m of memories){const value=score(query,m.key+" "+m.content,m.importance);if(value>=0.12)results.push({id:m.id,source:"memory",title:m.key,content:m.content,score:Number(value.toFixed(3)),importance:m.importance,createdAt:m.updatedAt,evidence:"stored_memory"});}
 for(const mission of missions)for(const task of mission.tasks){if(task.status!=="completed"||!task.output)continue;const content=task.output.slice(0,12000);const value=score(query,mission.objective+" "+task.title+" "+(task.taskBrief??"")+" "+content);if(value>=0.12)results.push({id:task.id,source:"mission",title:task.title,content,score:Number(value.toFixed(3)),agentId:task.agentId,missionId:mission.id,createdAt:task.finishedAt??mission.updatedAt,evidence:"completed_task_report"});}
 results.sort((a,b)=>b.score-a.score||b.createdAt.localeCompare(a.createdAt));return{results:results.slice(0,Math.max(1,Math.min(20,limit))),method:"hybrid-lexical-v1",disclaimer:"Ranked by token overlap, bilingual concept aliases, importance and recency. This is not vector-embedding retrieval or verified factual reasoning."};
}
