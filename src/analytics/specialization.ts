import { AGENTS } from "../agents/registry.js";
import type { Mission, QualityReview } from "../domain/types.js";

export type SkillConfidence = "none" | "low" | "medium" | "high";
export type SkillStatus = "unproven" | "emerging" | "developing" | "proven";
export interface AgentSkill {
  id: string;
  name: string;
  evidenceCount: number;
  completedTasks: number;
  failedTasks: number;
  averageQuality: number | null;
  rawScore: number | null;
  proficiency: number | null;
  confidence: SkillConfidence;
  status: SkillStatus;
  objectiveMatch: boolean;
}
export interface AgentSpecialization {
  agentId: string;
  title: string;
  skills: AgentSkill[];
  strongestSkill: string | null;
  evidenceCount: number;
  confidence: SkillConfidence;
}
const catalog: Record<string, Array<{id:string;name:string;terms:string[]}>> = {
  architect:[{id:"system-architecture",name:"معماری سیستم",terms:["architecture","system design","معماری","طراحی سیستم"]},{id:"technical-design",name:"طراحی فنی",terms:["technical design","tradeoff","interface","طراحی فنی","رابط"]},{id:"infrastructure",name:"زیرساخت",terms:["infrastructure","deployment","scalability","زیرساخت","استقرار","مقیاس"]}],
  security:[{id:"threat-modeling",name:"مدل‌سازی تهدید",terms:["threat","threat model","تهدید","مدل تهدید"]},{id:"application-security",name:"امنیت نرم‌افزار",terms:["security","vulnerability","authentication","امنیت","آسیب‌پذیری","احراز هویت"]},{id:"privacy",name:"حریم خصوصی",terms:["privacy","data protection","حریم خصوصی","حفاظت داده"]}],
  researcher:[{id:"research",name:"پژوهش",terms:["research","investigate","تحقیق","پژوهش"]},{id:"fact-checking",name:"راستی‌آزمایی",terms:["fact check","verify","evidence","راستی آزمایی","اعتبارسنجی","شواهد"]},{id:"synthesis",name:"ترکیب یافته‌ها",terms:["synthesis","synthesize","compare","جمع‌بندی","ترکیب یافته","مقایسه"]}],
  planner:[{id:"planning",name:"برنامه‌ریزی",terms:["plan","planning","برنامه","برنامه‌ریزی"]},{id:"prioritization",name:"اولویت‌بندی",terms:["priority","prioritization","اولویت","اولویت‌بندی"]},{id:"estimation",name:"برآورد",terms:["estimate","estimation","timeline","برآورد","زمان‌بندی"]}],
  developer:[{id:"typescript",name:"توسعه TypeScript",terms:["typescript","type script","تایپ‌اسکریپت"]},{id:"backend",name:"توسعه Backend و API",terms:["backend","api","server","بک‌اند","سرور","رابط برنامه‌نویسی"]},{id:"debugging",name:"رفع باگ",terms:["bug","debug","fix","خطا","باگ","رفع اشکال"]},{id:"implementation",name:"پیاده‌سازی",terms:["implement","implementation","build","پیاده‌سازی","ساخت"]}],
  reviewer:[{id:"code-review",name:"بازبینی کد",terms:["code review","review code","بازبینی کد"]},{id:"maintainability",name:"نگهداشت‌پذیری",terms:["maintainability","refactor","نگهداشت","بازآرایی"]},{id:"quality",name:"کیفیت نرم‌افزار",terms:["quality","correctness","کیفیت","درستی"]}],
  tester:[{id:"test-design",name:"طراحی تست",terms:["test","testing","آزمون","تست"]},{id:"integration-testing",name:"تست یکپارچه",terms:["integration test","end-to-end","یکپارچه","سرتاسری"]},{id:"edge-cases",name:"سناریوهای مرزی",terms:["edge case","boundary","سناریوی مرزی","حالت مرزی"]}],
  "data-analyst":[{id:"data-analysis",name:"تحلیل داده",terms:["data analysis","dataset","تحلیل داده","مجموعه داده"]},{id:"statistics",name:"آمار",terms:["statistics","statistical","آمار","آماری"]},{id:"visualization",name:"مصورسازی",terms:["visualization","chart","dashboard","مصورسازی","نمودار","داشبورد"]}],
  "web-researcher":[{id:"web-research",name:"پژوهش وب",terms:["web research","website","internet","پژوهش وب","وب","اینترنت","سایت"]},{id:"source-evaluation",name:"ارزیابی منابع",terms:["source","citation","reliability","منبع","استناد","اعتبار منبع"]}],
  "media-director":[{id:"creative-direction",name:"هدایت خلاقه",terms:["creative direction","creative brief","هدایت خلاقه","brief"]},{id:"storyboarding",name:"استوری‌بورد",terms:["storyboard","shot list","استوری‌بورد","فهرست نما"]},{id:"media-planning",name:"برنامه‌ریزی رسانه",terms:["media","video","animation","رسانه","ویدئو","انیمیشن"]}],
  "image-creator":[{id:"image-prompts",name:"پرامپت تصویر",terms:["image prompt","prompt","پرامپت تصویر","پرامپت"]},{id:"visual-design",name:"طراحی بصری",terms:["visual design","composition","lighting","طراحی بصری","ترکیب‌بندی","نورپردازی"]}],
  writer:[{id:"writing",name:"نویسندگی",terms:["write","writing","article","نوشتن","نویسندگی","مقاله"]},{id:"documentation",name:"مستندسازی",terms:["documentation","readme","مستندات","مستندسازی"]},{id:"editing",name:"ویرایش",terms:["edit","editing","proofread","ویرایش","بازنویسی"]}],
  "automation-operator":[{id:"automation",name:"اتوماسیون",terms:["automation","automate","اتوماسیون","خودکارسازی"]},{id:"workflow",name:"گردش‌کار",terms:["workflow","pipeline","گردش کار","خط لوله"]},{id:"integrations",name:"یکپارچه‌سازی",terms:["integration","mcp","connector","یکپارچه‌سازی","اتصال ابزار"]}],
  "qa-monitor":[{id:"quality-assurance",name:"تضمین کیفیت",terms:["quality assurance","qa","تضمین کیفیت","کنترل کیفیت"]},{id:"monitoring",name:"پایش",terms:["monitor","monitoring","پایش","نظارت"]},{id:"risk-assessment",name:"ارزیابی ریسک",terms:["risk","risk assessment","ریسک","ارزیابی ریسک"]}]
};
const normalize=(value:string)=>value.toLocaleLowerCase().replace(/[\u200c\s]+/g," ").trim();
const matches=(text:string,terms:string[])=>terms.some(term=>normalize(text).includes(normalize(term)));
export function buildAgentSpecialization(missions:Mission[],reviews:QualityReview[],objective=""){
 const reviewByTask=new Map(reviews.map(review=>[review.taskId,review]));
 const normalizedObjective=normalize(objective);
 const agents:AgentSpecialization[]=AGENTS.filter(agent=>agent.id!=="commander").map(agent=>{
  const tasks=missions.flatMap(mission=>mission.tasks.filter(task=>task.agentId===agent.id).map(task=>({task,mission})));
  const skills=(catalog[agent.id]??[]).map(definition=>{
   const relevant=tasks.filter(({task,mission})=>matches([task.title,task.taskBrief??"",mission.objective].join(" "),definition.terms));
   const completed=relevant.filter(({task})=>task.status==="completed");
   const failed=relevant.filter(({task})=>task.status==="failed");
   const evidenceCount=completed.length+failed.length;
   const skillReviews=relevant.map(({task})=>reviewByTask.get(task.id)).filter((review):review is QualityReview=>Boolean(review));
   const averageQuality=skillReviews.length?Math.round(skillReviews.reduce((sum,review)=>sum+review.score,0)/skillReviews.length):null;
   const successRate=evidenceCount?completed.length/evidenceCount*100:null;
   const rawScore=averageQuality===null?successRate:successRate===null?averageQuality:averageQuality*0.7+successRate*0.3;
   const count=Math.max(evidenceCount,skillReviews.length);
   const proficiency=rawScore===null?null:Math.round((rawScore*count+50*3)/(count+3));
   const confidence:SkillConfidence=count===0?"none":count>=8?"high":count>=3?"medium":"low";
   const status:SkillStatus=proficiency===null?"unproven":count<2?"emerging":count<5?"developing":"proven";
   return {id:definition.id,name:definition.name,evidenceCount:count,completedTasks:completed.length,failedTasks:failed.length,averageQuality,rawScore:rawScore===null?null:Math.round(rawScore),proficiency,confidence,status,objectiveMatch:matches(normalizedObjective,definition.terms)};
  });
  const evidenced=skills.filter(skill=>skill.proficiency!==null).sort((a,b)=>(b.proficiency??0)-(a.proficiency??0));
  return {agentId:agent.id,title:agent.title,skills,strongestSkill:evidenced[0]?.name??null,evidenceCount:skills.reduce((sum,skill)=>sum+skill.evidenceCount,0),confidence:skills.some(s=>s.confidence==="high")?"high":skills.some(s=>s.confidence==="medium")?"medium":skills.some(s=>s.confidence==="low")?"low":"none"};
 });
 return {generatedAt:new Date().toISOString(),agents};
}
