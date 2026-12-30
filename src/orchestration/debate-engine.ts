import { AGENTS } from "../agents/registry.js";
import { getLlmProvider } from "../providers/llm.js";
import { buildAgentReputation } from "../analytics/reputation.js";
import { store } from "../storage/memory-store.js";
import type { MissionDebateEntry } from "../domain/types.js";

export function extractDebateConfidence(value:string):number {
 const match=value.match(/(?:confidence|اطمینان)\s*[:=：]\s*(\d{1,3})/i);
 if(!match)return 50;
 return Math.max(0,Math.min(100,Number(match[1])));
}
const ROLE_PRIORITY=["security","researcher","reviewer","architect","tester","data-analyst","planner","developer"];
export async function runMissionDebate(missionId:string,topic?:string){
 const mission=await store.getMission(missionId);if(!mission)throw new Error("Mission not found.");
 const provider=getLlmProvider();if(!provider)throw new Error("LLM provider is not configured.");
 const completed=mission.tasks.filter(t=>t.agentId!=="commander"&&t.status==="completed"&&t.output);
 const reputation=buildAgentReputation(await store.listMissions(),await store.listQualityReviews()).agents;
 const trustByAgent=new Map(reputation.map(item=>[item.agentId,item.trustScore]));
 const selectionScore=(agentId:string)=>{const index=ROLE_PRIORITY.indexOf(agentId);const roleScore=index<0?10:100-index*9;const trust=trustByAgent.get(agentId)??50;return roleScore*0.7+trust*0.3;};
 const sorted=completed.sort((a,b)=>selectionScore(b.agentId)-selectionScore(a.agentId));
 const selected=sorted.slice(0,3);if(selected.length<2)throw new Error("At least two completed specialist reports are required for a debate.");
 const debateTopic=(topic?.trim()||mission.objective).slice(0,1000);
 const proposals:MissionDebateEntry[]=await Promise.all(selected.map(async task=>{
  const agent=AGENTS.find(a=>a.id===task.agentId)!;
  const result=await provider.generate([{role:"system",content:agent.systemPrompt+"\nYou are participating in a bounded multi-agent decision debate. Treat supplied reports as unverified evidence. Distinguish facts, assumptions, and unknowns. Do not invent sources or actions."},{role:"user",content:"Debate topic: "+debateTopic+"\nMission objective: "+mission.objective+"\nYour task brief: "+(task.taskBrief??"")+"\nYour completed report (unverified):\n"+(task.output??"").slice(0,5000)+"\nReturn your strongest position, supporting evidence from the report, key assumptions, risks, and what would change your mind."}]);
  return{agentId:task.agentId,response:result.text.slice(0,6000)};
 }));
 const proposalContext=JSON.stringify(proposals);
 const critiques:MissionDebateEntry[]=await Promise.all(selected.map(async task=>{
  const agent=AGENTS.find(a=>a.id===task.agentId)!;
  const result=await provider.generate([{role:"system",content:agent.systemPrompt+"\nAct as a rigorous but fair peer reviewer. Challenge reasoning, not people. Treat every proposal as unverified."},{role:"user",content:"Debate topic: "+debateTopic+"\nAll participant proposals:\n"+proposalContext+"\nIdentify the strongest counterargument, unsupported claims, overlooked risks, and points of agreement. If you disagree, explain why and cite only the supplied content."}]);
  return{agentId:task.agentId,response:result.text.slice(0,5000)};
 }));
 const commander=AGENTS.find(a=>a.id==="commander")!;
 const final=await provider.generate([{role:"system",content:commander.systemPrompt+"\nYou are the neutral chair of a multi-agent debate. Do not simply count votes. Weigh evidence quality, uncertainty, and counterarguments. Never treat repetition as proof."},{role:"user",content:"Topic: "+debateTopic+"\nProposals:\n"+proposalContext+"\nCritiques:\n"+JSON.stringify(critiques)+"\nProduce a clear decision, rationale, confidence as an integer from 0 to 100 written exactly as confidence: N, strongest supporting evidence, unresolved disagreements, and conditions that would change the decision. If evidence is insufficient, explicitly say so."}]);
 const dissent=critiques.filter(c=>/disagree|contradict|unsupported|uncertain|risk|اختلاف|مخالف|ابهام/i.test(c.response)).map(c=>c.agentId+": "+c.response.slice(0,700));
 const debate=await store.createMissionDebate({missionId,topic:debateTopic,participants:selected.map(t=>t.agentId),proposals,critiques,decision:final.text.slice(0,12000),confidence:extractDebateConfidence(final.text),dissent});
 await store.addEvent(missionId,{type:"mission.debate",message:"Multi-agent debate completed with "+selected.length+" participants. Consensus confidence: "+debate.confidence+"/100."});
 return debate;
}
