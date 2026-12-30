CREATE TABLE IF NOT EXISTS strategy_experiments (
 id UUID PRIMARY KEY,
 name TEXT NOT NULL,
 control_key TEXT NOT NULL CHECK(control_key IN ('balanced','quality_first','coverage_first','availability_first')),
 treatment_key TEXT NOT NULL CHECK(treatment_key IN ('balanced','quality_first','coverage_first','availability_first')),
 status TEXT NOT NULL CHECK(status IN ('draft','running','paused','completed')),
 min_samples_per_arm INTEGER NOT NULL CHECK(min_samples_per_arm BETWEEN 5 AND 500),
 max_samples_per_arm INTEGER NOT NULL CHECK(max_samples_per_arm BETWEEN min_samples_per_arm AND 2000),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 started_at TIMESTAMPTZ,
 completed_at TIMESTAMPTZ,
 CHECK(control_key <> treatment_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS strategy_experiments_single_running_idx ON strategy_experiments((status)) WHERE status='running';
ALTER TABLE missions ADD COLUMN IF NOT EXISTS strategy_experiment_id UUID REFERENCES strategy_experiments(id) ON DELETE SET NULL;
ALTER TABLE missions ADD COLUMN IF NOT EXISTS strategy_experiment_arm TEXT CHECK(strategy_experiment_arm IN ('control','treatment'));
ALTER TABLE missions ADD COLUMN IF NOT EXISTS strategy_experiment_key TEXT CHECK(strategy_experiment_key IN ('balanced','quality_first','coverage_first','availability_first'));
CREATE INDEX IF NOT EXISTS missions_strategy_experiment_idx ON missions(strategy_experiment_id,strategy_experiment_arm);
CREATE TABLE IF NOT EXISTS strategy_experiment_runs (
 id UUID PRIMARY KEY,
 experiment_id UUID NOT NULL REFERENCES strategy_experiments(id) ON DELETE CASCADE,
 mission_id UUID NOT NULL UNIQUE REFERENCES missions(id) ON DELETE CASCADE,
 arm TEXT NOT NULL CHECK(arm IN ('control','treatment')),
 strategy_key TEXT NOT NULL CHECK(strategy_key IN ('balanced','quality_first','coverage_first','availability_first')),
 status TEXT NOT NULL CHECK(status IN ('completed','failed')),
 duration_ms BIGINT NOT NULL CHECK(duration_ms >= 0),
 completed_tasks INTEGER NOT NULL CHECK(completed_tasks >= 0),
 failed_tasks INTEGER NOT NULL CHECK(failed_tasks >= 0),
 average_structural_quality INTEGER CHECK(average_structural_quality BETWEEN 0 AND 100),
 estimated_tokens INTEGER NOT NULL CHECK(estimated_tokens >= 0),
 actual_cost_usd NUMERIC(12,6),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS strategy_experiment_runs_arm_idx ON strategy_experiment_runs(experiment_id,arm,created_at);
