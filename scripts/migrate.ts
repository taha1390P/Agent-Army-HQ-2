import "dotenv/config";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Pool } from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required to run migrations.");
const pool = new Pool({ connectionString, max: 1 });
const client = await pool.connect();
try {
  await client.query("BEGIN");
  await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())");
  for (const version of ["001_initial", "002_mission_events", "003_mission_jobs", "004_agent_memory", "005_tool_approvals", "006_research_approval_execution", "007_agent_messages", "008_quality_reviews", "009_agent_lessons", "010_smart_agent_allocation", "011_task_dependencies", "012_dynamic_task_planning", "013_adaptive_mission_control", "014_multi_agent_debate", "015_strategy_experiment_versions", "016_strategy_experiment_lab", "017_autonomous_strategy_evolution", "018_verified_skill_promotions", "019_resource_cost_intelligence", "020_security_audit_events"]) {
    const applied = await client.query("SELECT version FROM schema_migrations WHERE version=$1", [version]);
    if (applied.rowCount === 0) {
      const sql = await readFile(resolve(process.cwd(), `db/migrations/${version}.sql`), "utf8");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations(version) VALUES($1)", [version]);
      console.log("Applied migration:", version);
    } else {
      console.log("Migration already applied:", version);
    }
  }
  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  client.release();
  await pool.end();
}
