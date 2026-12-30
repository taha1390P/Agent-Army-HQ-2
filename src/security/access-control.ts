import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "../config/env.js";
import type { SecurityActor } from "../domain/types.js";
const rateBuckets=new Map<string,number[]>();
const digest=(value:string)=>createHash("sha256").update(value).digest();
function sameSecret(supplied:string,expected:string):boolean{return timingSafeEqual(digest(supplied),digest(expected));}
function agentTokens():Record<string,string>{try{const parsed=JSON.parse(env.AGENT_API_TOKENS) as unknown;if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))return{};return Object.fromEntries(Object.entries(parsed).filter(([id,token])=>/^[a-z][a-z0-9-]{1,39}$/.test(id)&&typeof token==="string"&&token.length>=24));}catch{return{};}}
export function authenticateApiToken(token:string):SecurityActor|null{
 if(env.API_AUTH_TOKEN&&sameSecret(token,env.API_AUTH_TOKEN))return{role:"admin",id:"operator"};
 if(env.API_READ_TOKEN&&sameSecret(token,env.API_READ_TOKEN))return{role:"read_only",id:"reader"};
 for(const [agentId,secret] of Object.entries(agentTokens()))if(sameSecret(token,secret))return{role:"agent",id:agentId};
 if(!env.API_AUTH_TOKEN&&env.NODE_ENV!=="production")return{role:"admin",id:"development-operator"};
 return null;
}
export function canAccessPath(actor:SecurityActor,method:string,url:string):boolean{
 const path=url.split("?")[0]??url;if(actor.role==="admin")return true;if(actor.role==="anonymous")return false;if(path==="/api/security/audit")return false;
 if(actor.role==="read_only")return method==="GET"||method==="HEAD";
 if(actor.role==="agent"&&(method==="GET"||method==="HEAD")&&path==="/api/approvals")return false;
 if(method==="GET"||method==="HEAD"){
  if(actor.role==="agent"&&!["/api/agents","/api/system/status","/api/security/status","/api/memory"].includes(path))return false;
  if(path==="/api/memory"){const params=new URLSearchParams(url.split("?")[1]??"");const scope=params.get("scope"),scopeId=params.get("scopeId");return(scope==="shared"&&(!scopeId||scopeId==="shared"))||(scope==="agent"&&scopeId===actor.id);}
  return true;
 }
 return(method==="POST"&&["/api/memory/search","/api/memory","/api/approvals"].includes(path));
}
export function canAgentUseTool(agentId:string,toolId:string):boolean{
 const defaults:Record<string,string[]>={"researcher":["web-research"],"web-researcher":["web-research"],"image-creator":["image-generation"],"media-director":["image-generation","video-generation"],"automation-operator":["workflow-automation"],"developer":["developer-tools"]};
 let overrides:Record<string,unknown>={};try{const parsed=JSON.parse(env.AGENT_TOOL_PERMISSIONS) as unknown;if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed))overrides=parsed as Record<string,unknown>;}catch{}
 const configured=overrides[agentId];const allowed=Array.isArray(configured)?configured.filter((x):x is string=>typeof x==="string"):defaults[agentId]??[];
 return allowed.includes(toolId);
}
export function withinRateLimit(key:string,now=Date.now(),limit=env.API_RATE_LIMIT_PER_MINUTE):boolean{
 const bucket=rateBuckets.get(key)??[];const recent=bucket.filter(time=>now-time<60_000);if(recent.length>=limit){rateBuckets.set(key,recent);return false;}recent.push(now);rateBuckets.set(key,recent);
 if(rateBuckets.size>5000)for(const[id,times]of rateBuckets)if(!times.length||now-(times.at(-1)??now)>120_000)rateBuckets.delete(id);
 return true;
}
