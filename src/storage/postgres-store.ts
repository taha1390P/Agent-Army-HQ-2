import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import type { AgentRecord, Mission, MissionEvent, MissionTask } from "../domain/types.js";
import { AGENTS } from "../agents/registry.js";

type MissionRow = { id:string; objective:string; status:Mission["status"]; created_at:Date|string; updated_at:Date|string; summary:string|null; error:string|null; execution_mode:Mission["executionMode"] };
type TaskRow = { id:string; agent_id:string; title:string; status:MissionTask["status"]; output:string|null; error:string|null; started_at:Date|string|null; finished_at:Date|string|null };
const iso=(value:Date|string|null|undefined)=>value?new Date(value).toISOString():undefined;

class PostgresStore {
  private readonly pool:Pool;
  private readonly agents=new Map<string,AgentRecord>(AGENTS.map(agent=>[agent.id,{...agent,status:"idle"}]));
  constructor(connectionString:string){this.pool=new Pool({connectionString, max:10, idleTimeoutMillis:30_000, connectionTimeoutMillis:8_000});}
  async initialize():Promise<void>{
    await this.pool.query(`CREATE TABLE IF NOT EXISTS missions (id UUID PRIMARY KEY, objective TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('queued','running','completed','failed')), created_at TIMESTAMPTZ NOT NULL, updated_at TIMESTAMPTZ NOT NULL, summary TEXT, error TEXT, execution_mode TEXT NOT NULL CHECK(execution_mode IN ('live','mock','not_configured')));
    CREATE TABLE IF NOT EXISTS mission_tasks (id UUID PRIMARY KEY, mission_id UUID NOT NULL REFERENCES missions(id) ON DELETE CASCADE, agent_id TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('queued','running','completed','failed')), output TEXT, error TEXT, started_at TIMESTAMPTZ, finished_at TIMESTAMPTZ);
    CREATE INDEX IF NOT EXISTS mission_tasks_mission_idx ON mission_tasks(mission_id);
    CREATE INDEX IF NOT EXISTS missions_created_at_idx ON missions(created_at DESC);
    CREATE TABLE IF NOT EXISTS agent_runtime (agent_id TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status IN ('idle','working','disabled')), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS mission_events (id UUID PRIMARY KEY, mission_id UUID NOT NULL REFERENCES missions(id) ON DELETE CASCADE, type TEXT NOT NULL, message TEXT NOT NULL, agent_id TEXT, task_id UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE INDEX IF NOT EXISTS mission_events_mission_created_idx ON mission_events(mission_id, created_at);`);
    for(const agent of AGENTS) await this.pool.query("INSERT INTO agent_runtime(agent_id,status) VALUES($1,'idle') ON CONFLICT(agent_id) DO NOTHING",[agent.id]);
  }
  async listAgents():Promise<AgentRecord[]>{
    const {rows}=await this.pool.query("SELECT agent_id,status FROM agent_runtime");
    return AGENTS.map(agent=>({...agent,status:(rows.find(row=>row.agent_id===agent.id)?.status??"idle") as AgentRecord["status"]}));
  }
  async setAgentStatus(id:string,status:AgentRecord["status"]):Promise<void>{await this.pool.query("INSERT INTO agent_runtime(agent_id,status,updated_at) VALUES($1,$2,now()) ON CONFLICT(agent_id) DO UPDATE SET status=EXCLUDED.status,updated_at=now()",[id,status]);}
  async createMission(objective:string,agentIds:string[],executionMode:Mission["executionMode"]):Promise<Mission>{
    const client=await this.pool.connect();const now=new Date().toISOString();
    const mission:Mission={id:randomUUID(),objective,status:"queued",createdAt:now,updatedAt:now,tasks:agentIds.map(agentId=>({id:randomUUID(),agentId,title:AGENTS.find(a=>a.id===agentId)?.title??agentId,status:"queued"})),executionMode};
    try{await client.query("BEGIN");await client.query("INSERT INTO missions(id,objective,status,created_at,updated_at,execution_mode) VALUES($1,$2,$3,$4,$5,$6)",[mission.id,objective,mission.status,now,now,executionMode]);for(const task of mission.tasks)await client.query("INSERT INTO mission_tasks(id,mission_id,agent_id,title,status) VALUES($1,$2,$3,$4,$5)",[task.id,mission.id,task.agentId,task.title,task.status]);await client.query("INSERT INTO mission_events(id,mission_id,type,message,created_at) VALUES($1,$2,$3,$4,$5)",[randomUUID(),mission.id,"mission.created","Mission created and queued.",now]);await client.query("COMMIT");return mission;}catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
  }
  private async hydrate(row:MissionRow):Promise<Mission>{
    const {rows}=await this.pool.query<TaskRow>("SELECT id,agent_id,title,status,output,error,started_at,finished_at FROM mission_tasks WHERE mission_id=$1 ORDER BY title",[row.id]);
    return {id:row.id,objective:row.objective,status:row.status,createdAt:iso(row.created_at)!,updatedAt:iso(row.updated_at)!,...(row.summary!==null?{summary:row.summary}:{}),...(row.error!==null?{error:row.error}:{}),executionMode:row.execution_mode,tasks:rows.map(t=>({id:t.id,agentId:t.agent_id,title:t.title,status:t.status,...(t.output!==null?{output:t.output}:{}),...(t.error!==null?{error:t.error}:{}),...(iso(t.started_at)?{startedAt:iso(t.started_at)!}:{}),...(iso(t.finished_at)?{finishedAt:iso(t.finished_at)!}:{})}))};
  }
  async addEvent(missionId:string,event:Omit<MissionEvent,"id"|"missionId"|"createdAt">):Promise<void>{
    await this.pool.query("INSERT INTO mission_events(id,mission_id,type,message,agent_id,task_id) VALUES($1,$2,$3,$4,$5,$6)",[randomUUID(),missionId,event.type,event.message,event.agentId??null,event.taskId??null]);
  }
  async listEvents(missionId:string):Promise<MissionEvent[]>{
    const {rows}=await this.pool.query("SELECT id,mission_id,type,message,agent_id,task_id,created_at FROM mission_events WHERE mission_id=$1 ORDER BY created_at ASC",[missionId]);
    return rows.map(row=>({id:row.id,missionId:row.mission_id,type:row.type,message:row.message,...(row.agent_id ? {agentId:row.agent_id} : {}),...(row.task_id ? {taskId:row.task_id} : {}),createdAt:iso(row.created_at)!}));
  }
  async getMission(id:string):Promise<Mission|undefined>{const {rows}=await this.pool.query<MissionRow>("SELECT * FROM missions WHERE id=$1",[id]);return rows[0]?this.hydrate(rows[0]):undefined;}
  async listMissions():Promise<Mission[]>{const {rows}=await this.pool.query<MissionRow>("SELECT * FROM missions ORDER BY created_at DESC LIMIT 200");return Promise.all(rows.map(row=>this.hydrate(row)));}
  async updateMission(id:string,patch:Partial<Mission>):Promise<Mission>{
    const current=await this.getMission(id);if(!current)throw new Error("Mission not found.");
    const next={...current,...patch,updatedAt:new Date().toISOString()};
    await this.pool.query("UPDATE missions SET status=$2,updated_at=$3,summary=$4,error=$5 WHERE id=$1",[id,next.status,next.updatedAt,next.summary??null,next.error??null]);return next;
  }
  async updateTask(missionId:string,taskId:string,patch:Partial<MissionTask>):Promise<Mission>{
    const current=await this.getMission(missionId);if(!current)throw new Error("Mission not found.");
    const task=current.tasks.find(item=>item.id===taskId);if(!task)throw new Error("Task not found.");
    const next={...task,...patch};
    await this.pool.query("UPDATE mission_tasks SET status=$3,output=$4,error=$5,started_at=$6,finished_at=$7 WHERE mission_id=$1 AND id=$2",[missionId,taskId,next.status,next.output??null,next.error??null,next.startedAt??null,next.finishedAt??null]);
    await this.pool.query("UPDATE missions SET updated_at=now() WHERE id=$1",[missionId]);return (await this.getMission(missionId))!;
  }
  async close():Promise<void>{await this.pool.end();}
}
export { PostgresStore };
