import { AGENTS } from "../agents/registry.js";
import type { AgentAssignment, AgentRecord, Mission, QualityReview } from "../domain/types.js";
import { buildAgentReputation } from "../analytics/reputation.js";
import { buildAgentSpecialization } from "../analytics/specialization.js";
import { buildAgentIntelligence } from "../analytics/agent-intelligence.js";
export interface AllocationResult { agentIds:string[]; assignments:Record<string,AgentAssignment>; mode:"auto"|"all"|"manual"; candidates:Array<{agentId:string;score:number;relevance:number;performance:number;availability:number;trendAdjustment:number;selected:boolean;reason:string}>; }
const profiles:Record<string,string[]> = {
architect:["architecture","architect","system design","technical design","معماری","طراحی سیستم","ساختار نرم افزار","زیرساخت"],
security:["security","secure","vulnerability","threat","privacy","authentication","authorization","امنیت","آسیب پذیری","تهدید","حریم خصوصی","احراز هویت"],
researcher:["research","investigate","analyze","analysis","compare","fact check","تحقیق","پژوهش","بررسی","تحلیل","مقایسه","منابع"],
planner:["plan","planning","roadmap","strategy","milestone","project plan","برنامه","نقشه راه","استراتژی","مراحل","زمان بندی","اولویت"],
developer:["build","develop","implement","code","coding","api","backend","frontend","bug","programming","ساخت","توسعه","پیاده سازی","کدنویسی","برنامه نویسی","وب اپ","اپلیکیشن","بازی"],
reviewer:["review","audit","refactor","code review","بازبینی","ممیزی","بازنگری","بررسی کد","بهینه سازی کد"],
tester:["test","testing","validate","validation","qa","edge case","تست","آزمون","اعتبارسنجی","سناریوی مرزی","خطایابی"],
"data-analyst":["data","dataset","analytics","metric","statistics","chart","dashboard","داده","آمار","شاخص","نمودار","داشبورد","تحلیل داده"],
"web-researcher":["web","internet","online","website","sources","current information","وب","اینترنت","سایت","آنلاین","جستجوی اینترنتی","اطلاعات روز"],
"media-director":["video","animation","storyboard","film","media","clip","ویدئو","فیلم","انیمیشن","استوری بورد","کلیپ","رسانه"],
"image-creator":["image","photo","picture","logo","poster","visual","illustration","تصویر","عکس","لوگو","پوستر","طرح گرافیکی","تصویرسازی"],
writer:["write","writing","article","copy","content","documentation","document","متن","مقاله","محتوا","نوشتن","مستندات","سناریو"],
"automation-operator":["automation","workflow","integration","mcp","automate","pipeline","اتوماسیون","گردش کار","یکپارچه سازی","اتصال ابزار","فرایند خودکار"],
"qa-monitor":["quality","monitor","release","quality assurance","risk assessment","کیفیت","پایش","نظارت","آمادگی انتشار","کنترل کیفیت","ارزیابی ریسک"]
};
const fallback=["planner","researcher","writer","tester","qa-monitor"];
const clean=(value:string)=>value.toLocaleLowerCase().replace(/[\u200c\s]+/g," ").trim();
export function allocateAgents(objective:string,agents:AgentRecord[],missions:Mission[],reviews:QualityReview[],mode:"auto"|"all"|"manual"="auto",manualIds:string[]=[]):AllocationResult{
 const reputation=buildAgentReputation(missions,reviews).agents,stats=new Map(reputation.map(x=>[x.agentId,x]));
 const intelligence=buildAgentIntelligence(missions,reviews,[],objective).agents,intelligenceStats=new Map(intelligence.map(x=>[x.agentId,x]));
 const specialization=buildAgentSpecialization(missions,reviews,objective).agents,skillStats=new Map(specialization.map(x=>[x.agentId,x]));
 const active=agents.filter(a=>a.id!=="commander"&&a.status!=="disabled"),text=clean(objective);
 const matched=Object.entries(profiles).map(([agentId,terms])=>({agentId,hits:terms.filter(term=>text.includes(clean(term)))})).filter(x=>x.hits.length>0);
 const relevance=new Map<string,number>();
 for(const item of matched)relevance.set(item.agentId,Math.min(100,item.hits.length*32));
 if(matched.length===0)for(const id of fallback)relevance.set(id,id==="planner"?55:id==="researcher"?48:id==="writer"?42:id==="tester"?38:34);
 else {if(!relevance.has("planner"))relevance.set("planner",24);if(!relevance.has("tester"))relevance.set("tester",18);if(!relevance.has("qa-monitor"))relevance.set("qa-monitor",16);}
 const scored=active.map(agent=>{
  const rel=relevance.get(agent.id)??0,stat=stats.get(agent.id),trust=stat?.trustScore??50,skill=skillStats.get(agent.id),matchedSkills=skill?.skills.filter(x=>x.objectiveMatch)??[],skillFit=matchedSkills.length?Math.max(...matchedSkills.map(x=>x.proficiency??50)):50;
  const confidence=stat?.confidence==="high"?1:stat?.confidence==="medium"?0.75:stat?.confidence==="low"?0.45:0.35,trustAdjusted=50+(trust-50)*confidence;
  const availability=agent.status==="idle"?100:35,trendAdjustment=intelligenceStats.get(agent.id)?.adaptiveAdjustment??0,adjustedPerformance=Math.max(0,Math.min(100,trustAdjusted+trendAdjustment)),score=Math.round(rel*0.68+adjustedPerformance*0.17+skillFit*0.07+availability*0.08-(agent.status==="working"?8:0));
  const hits=matched.find(x=>x.agentId===agent.id)?.hits??[];
  const trendLabel=trendAdjustment>0?"روند QA رو به بهبود":trendAdjustment<0?"روند QA نزولی":"روند QA بدون تغییر قابل اتکا";\n  const reason=hits.length?"تطابق تخصص با موضوع ("+hits.slice(0,3).join("، ")+")؛ ارتباط "+rel+"/100، اعتماد تعدیل‌شده "+Math.round(trustAdjusted)+"/100، تناسب مهارت "+Math.round(skillFit)+"/100 و "+trendLabel+" ("+(trendAdjustment>0?"+":"")+trendAdjustment+"). وضعیت "+(agent.status==="idle"?"آزاد":"مشغول")+".":"نقش پشتیبان برای پوشش "+(agent.id==="planner"?"برنامه‌ریزی":agent.id==="tester"?"اعتبارسنجی":agent.id==="qa-monitor"?"کنترل کیفیت":"وظایف عمومی")+"؛ ارتباط پایه "+rel+"/100، اعتماد تعدیل‌شده "+Math.round(trustAdjusted)+"/100، تناسب مهارت "+Math.round(skillFit)+"/100 و "+trendLabel+".";
  return {agentId:agent.id,score,relevance:rel,performance:Math.round(adjustedPerformance),availability,trendAdjustment,selected:false,reason};
 }).sort((a,b)=>b.score-a.score||a.agentId.localeCompare(b.agentId));
 let selected:string[];
 if(mode==="all")selected=active.map(a=>a.id);
 else if(mode==="manual")selected=[...new Set(manualIds.filter(id=>id!=="commander"&&active.some(a=>a.id===id)))];
 else {selected=scored.filter(x=>x.relevance>=18).slice(0,6).map(x=>x.agentId);if(selected.length<3)for(const x of scored){if(selected.length>=3)break;if(!selected.includes(x.agentId))selected.push(x.agentId);}selected=selected.slice(0,6);}
 const assignments:Record<string,AgentAssignment>={commander:{score:100,reason:"هماهنگی مرکزی، مدیریت همکاری و تلفیق خروجی همهٔ متخصصان."}};
 for(const id of selected){const item=scored.find(x=>x.agentId===id);assignments[id]=mode==="manual"?{reason:"این ایجنت به‌صورت دستی توسط سازندهٔ مأموریت انتخاب شد."}:mode==="all"?{reason:"به‌دلیل انتخاب صریح حالت تمام ایجنت‌ها، در مأموریت حضور دارد."}:{score:item?.score??0,reason:item?.reason??"انتخاب بر اساس پوشش تخصصی مأموریت."};}
 return {agentIds:["commander",...selected],assignments,mode,candidates:scored.map(x=>({...x,selected:selected.includes(x.agentId)}))};
}
