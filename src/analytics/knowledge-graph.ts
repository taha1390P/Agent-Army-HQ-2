import type { Mission, QualityReview } from "../domain/types.js";
import { AGENTS } from "../agents/registry.js";

export type KnowledgeNodeType = "agent" | "mission" | "concept";
export interface KnowledgeNode { id:string; type:KnowledgeNodeType; label:string; evidenceCount:number; conflict?:boolean; }
export interface KnowledgeEdge { id:string; source:string; target:string; relation:"participated_in"|"contributed_to"|"related_to"|"validated"|"conflicted_with"; evidenceCount:number; status?:"supported"|"failed"|"mixed"; }
const stop = new Set(["about","after","agent","also","and","are","based","build","could","from","have","into","mission","should","that","their","there","these","this","through","using","with","your","برای","باید","بوده","تواند","توانیم","درباره","دارای","دارد","داده","درست","روی","شود","شده","شوند","شما","کردن","کرده","کنند","کنیم","که","گرفته","گزارش","مأموریت","موضوع","مورد","هدف","همچنین","یک"]);
const normalize=(s:string)=>s.toLocaleLowerCase().replace(/[\u200c\s]+/g," ").trim();
function concepts(text:string):string[]{
 const tokens=text.match(/[a-z][a-z0-9+#.-]{3,}|[\u0600-\u06ff]{4,}/giu)??[];
 return [...new Set(tokens.map(normalize).filter(x=>!stop.has(x)))].slice(0,8);
}
export function buildKnowledgeGraph(missions:Mission[],reviews:QualityReview[],limit=160){
 const nodes=new Map<string,KnowledgeNode>(),edges=new Map<string,KnowledgeEdge>();
 const outcomes=new Map<string,Set<string>>();
 const addNode=(node:KnowledgeNode)=>nodes.set(node.id,{...node,evidenceCount:(nodes.get(node.id)?.evidenceCount??0)+node.evidenceCount});
 const addEdge=(source:string,target:string,relation:KnowledgeEdge["relation"],status?:KnowledgeEdge["status"])=>{
  const id=[source,target,relation].join("|"),old=edges.get(id);
  edges.set(id,{id,source,target,relation,evidenceCount:(old?.evidenceCount??0)+1,...(status?{status:old?.status&&old.status!==status?"mixed":status}:{})});
 };
 const reviewByTask=new Map(reviews.map(r=>[r.taskId,r]));
 for(const mission of missions){
  const mid="mission:"+mission.id;
  addNode({id:mid,type:"mission",label:mission.objective.slice(0,100),evidenceCount:1});
  for(const task of mission.tasks){
   if(task.agentId==="commander"||!["completed","failed"].includes(task.status))continue;
   const aid="agent:"+task.agentId;
   const agent=AGENTS.find(a=>a.id===task.agentId);
   addNode({id:aid,type:"agent",label:agent?.title??task.agentId,evidenceCount:1});
   addEdge(aid,mid,"participated_in");
   const review=reviewByTask.get(task.id);
   const status=review?.verdict==="pass"?"supported":review?.verdict==="fail"?"failed":undefined;
   const evidenceText=[task.title,task.taskBrief??"",mission.objective].join(" ");
   for(const concept of concepts(evidenceText)){
    const cid="concept:"+concept;
    addNode({id:cid,type:"concept",label:concept,evidenceCount:1});
    addEdge(aid,cid,"contributed_to",status);
    addEdge(mid,cid,"related_to");
    if(status){const set=outcomes.get(cid)??new Set<string>();set.add(status);outcomes.set(cid,set);}
   }
  }
 }
 for(const [cid,statuses] of outcomes)if(statuses.has("supported")&&statuses.has("failed")){const node=nodes.get(cid);if(node)nodes.set(cid,{...node,conflict:true});}
 const orderedNodes=[...nodes.values()].sort((a,b)=>b.evidenceCount-a.evidenceCount||a.label.localeCompare(b.label)).slice(0,Math.max(1,Math.min(300,limit)));
 const allowed=new Set(orderedNodes.map(n=>n.id));
 const orderedEdges=[...edges.values()].filter(e=>allowed.has(e.source)&&allowed.has(e.target)).sort((a,b)=>b.evidenceCount-a.evidenceCount).slice(0,Math.max(1,Math.min(500,limit*3)));
 return {generatedAt:new Date().toISOString(),summary:{nodes:orderedNodes.length,edges:orderedEdges.length,agents:orderedNodes.filter(n=>n.type==="agent").length,missions:orderedNodes.filter(n=>n.type==="mission").length,concepts:orderedNodes.filter(n=>n.type==="concept").length,conflicts:orderedNodes.filter(n=>n.conflict).length},nodes:orderedNodes,edges:orderedEdges,policy:"Derived only from completed/failed task metadata and linked QA verdicts. Concept extraction is lexical; edges are evidence links, not verified causal claims."};
}
