# Agent Army HQ

A provider-agnostic multi-agent orchestration service. The initial runtime includes 15 specialist roles, a Commander synthesis stage, bounded parallel task execution, a Fastify API, and optional PostgreSQL persistence.

## Requirements

- Node.js 22+
- npm
- Optional PostgreSQL 14+ database for durable mission/task history
- An OpenAI-compatible model endpoint and API key for live execution

## Local setup

```bash
npm install
cp .env.example .env
npm run dev
```

Without a configured model provider, missions can be created but live execution is disabled. Set `LLM_PROVIDER=openai-compatible`, `LLM_API_KEY`, `LLM_MODEL`, and optionally `LLM_BASE_URL` in your local `.env` file. Never commit `.env`.

For local-only orchestration tests, `LLM_PROVIDER=mock` produces clearly labelled mock output, not genuine AI analysis.

## PostgreSQL persistence

Set `DATABASE_URL` to a PostgreSQL connection string. Then run:

```bash
npm run db:migrate
npm run dev
```

When `DATABASE_URL` is absent, the service uses an in-memory store and all mission history is lost on restart. When configured, mission records, task reports, agent runtime statuses, and mission activity events are stored in PostgreSQL. The migration runner applies numbered migrations in order, including `003_mission_jobs.sql` for the worker queue and `004_agent_memory.sql` for agent/shared memory.

## Command dashboard

Open the service root URL (for example `http://localhost:3000/`) to use the responsive Agent Army HQ dashboard. It shows the 15-agent roster and runtime states, mission list and task progress, mission detail/activity timeline, shared memory, provider and persistence status, and a form to create missions and enqueue execution. If API authentication is enabled, enter the bearer token in the dashboard token field; it is held in the current browser session only. The dashboard refreshes operational data periodically. The page itself is served separately from protected `/api/*` routes.

## API

- `GET /health` — health check
- `GET /api/system/status` — runtime configuration summary
- `GET /api/agents` — list registered agents
- `POST /api/missions` — create a mission
- `GET /api/missions` — list recent missions
- `GET /api/missions/:id` — inspect a mission
- `GET /api/missions/:id/events` — read the mission activity timeline (creation, agent task lifecycle, and final status)
- `POST /api/missions/:id/run` — enqueue mission execution (returns `202`)
- `GET /api/memory?scope=agent&scopeId=commander` — inspect an agent memory set
- `GET /api/memory?scope=shared&scopeId=shared` — inspect shared memory
- `POST /api/memory` — upsert a private or shared memory entry

Mission detail responses include the associated job state (`queued`, `running`, `completed`, or `failed`). The background worker claims jobs with PostgreSQL row locks (`FOR UPDATE SKIP LOCKED`), leases active work, heartbeats the lease, and retries failures up to three times with a short backoff. Completed specialist tasks are skipped when a mission is resumed.

If `API_AUTH_TOKEN` is set, all `/api/*` routes require `Authorization: Bearer <token>`. Production mode refuses to start without an API token.

## Safety and current limitations

Agents now receive up to eight relevant shared memories and eight private memories as historical context, and successful reports are saved to the agent memory store. Successful executive summaries are also written to shared memory. Memory content is treated as untrusted historical data, not instructions. The runtime does not execute shell commands, browser automation, MCP tools, or external write actions. Stage 9 adds read-only public web research through Tavily: direct searches require an exact-query, one-time human approval, and the researcher agent can consume a matching approval during mission execution. Other connectors still require scoped credentials, approval gates, audit events, and budget controls. PostgreSQL stores mission data and a lease-based mission queue. The in-memory fallback has a volatile queue. Multi-instance workers use database row locking, but real database-backed concurrency and crash-recovery still need an integration test against a configured PostgreSQL instance.

## Quality checks

```bash
npm run typecheck
npm test
npm run build
```


## Stage 7 — Tool integration and approval foundation

The tool registry declares web research, image generation, video generation, workflow automation, and developer-tool connectors. All connectors are intentionally non-executable until a provider is configured and a scoped execution adapter is reviewed.

- `GET /api/tools` lists registered connector capabilities and risk levels.
- `POST /api/approvals` records a proposed tool action from a known agent.
- `GET /api/approvals?status=pending` lists approval requests.
- `PATCH /api/approvals/:id` records an explicit human approval or rejection.
- Approval decisions are audit records only; they do not execute external actions.
- PostgreSQL stores approvals in `tool_approvals`; the in-memory adapter supports local tests.
- No shell, browser, account, billing, or external write action is enabled by this stage.


## Stage 8 — Live LLM provider diagnostics

- `GET /api/system/provider` reports whether a provider is configured, its safe model/base URL metadata, and whether a key is present. It never returns the secret.
- `POST /api/system/provider/test` sends a minimal connection-check prompt to the configured provider and reports the result and latency.
- Provider errors are returned as sanitized guidance; raw upstream response bodies are not exposed by this diagnostic endpoint.
- Configure `LLM_PROVIDER=openai-compatible`, `LLM_API_KEY`, `LLM_BASE_URL`, and `LLM_MODEL` as server environment variables. Do not commit credentials or paste them into source files.
- The mock provider can test the wiring, but it is not a real model connection.


## Stage 9 — Approval-gated web research

- The research adapter uses Tavily's search API with a 12-second timeout and a maximum of five normalized results.
- Configure `WEB_RESEARCH_API_KEY` on the server. The secret is never returned by status endpoints or sent to the browser.
- `GET /api/research/status` reports provider readiness without exposing credentials.
- `POST /api/research/search` requires an approval ID and the exact query text that was approved. Approval records are consumed atomically after one search attempt; a consumed approval cannot be reused.
- Search output is normalized to title, HTTP(S) URL, bounded snippet, optional score/date, and optional short answer. Raw provider payloads are not returned.
- Create a `web-research` approval using `POST /api/approvals` with `requestedByAgentId: "researcher"` and `payloadSummary` equal to the exact query. Approve it with `PATCH /api/approvals/:id`, then call `POST /api/research/search` with the same query and approval ID.
- PostgreSQL installations must run `npm run db:migrate` to apply `006_research_approval_execution.sql`. The migration adds the one-time `executed` approval state.
- A configured API key is required for live research. Tests do not make paid external calls.
- To let the researcher use live sources inside a mission, create an approval whose payload summary exactly matches the mission objective, approve it with the dashboard third button, and run a mission containing the researcher agent. The approval is consumed once by the researcher task.


## Stage 10 — Approval-gated image generation

- Image generation uses the Replicate Predictions API. Default model: `black-forest-labs/flux-schnell`; override with `REPLICATE_IMAGE_MODEL=owner/model`.
- Configure `REPLICATE_API_TOKEN` only on the server. It is never returned by status endpoints or sent to the browser.
- `GET /api/images/status` reports provider readiness. `POST /api/images/generate` requires an approved `image-generation` approval whose payload summary exactly matches the prompt. Approval is atomically consumed before generation.
- Prompts are limited to 1,500 characters, generation has a 90-second timeout, and output URLs must use HTTPS Replicate delivery hosts.
- For a mission, approve the exact objective for agent `image-creator`, then run a mission containing that agent. Tests do not make paid external calls.


## Stage 11 — Approval-gated video generation

- Video generation uses the Replicate Predictions API. Default model: `minimax/video-01`; override with `REPLICATE_VIDEO_MODEL=owner/model`. Confirm that the selected model is available to your Replicate account and accepts a text prompt.
- Configure `REPLICATE_API_TOKEN` only on the server. It is shared with the image adapter and is never returned by status endpoints or sent to the browser.
- `GET /api/videos/status` reports provider readiness. `POST /api/videos/generate` requires an approved `video-generation` approval whose payload summary exactly matches the prompt. Approval is consumed before generation to prevent duplicate charges.
- Prompts are limited to 1,800 characters, generation has a three-minute timeout, and output URLs must use HTTPS Replicate delivery hosts.
- To let the `media-director` agent generate a video during a mission, create and approve a `video-generation` approval whose prompt exactly matches the mission objective, with `requestedByAgentId: "media-director"`, then run a mission containing that agent.\n- Tests validate approval and request handling without making paid external calls.


## Stage 12 — Agent Communication & Collaboration

- Persistent mailbox for direct messages, questions, task handoffs, peer reviews, responses, and broadcasts.
- `POST /api/messages` sends a message; `kind: "broadcast"` fans it out to all other registered agents.
- `GET /api/agents/:agentId/messages?direction=inbox|sent|all` reads an agent mailbox. Optional `missionId` and `limit` filters are supported.
- `PATCH /api/messages/:id` marks a message `read` or `resolved`.
- Specialist agents automatically send a handoff message to Commander when they complete a mission task. Commander reads those messages during executive synthesis.
- Messages are persisted in memory for development and PostgreSQL through migration `007_agent_messages.sql`.
- This stage adds the collaboration transport and mission handoffs; free-form autonomous agent-to-agent dialogue and dynamic delegation policies remain a later capability, not something to claim as already active.


## Stage 18: Explainable smart agent allocation

Missions default to `selectionMode: "auto"` when no `agentIds` are supplied. The deterministic allocator matches the objective against specialist capability profiles, adjusts ranking with historical performance (confidence-weighted) and current runtime availability, and selects up to six specialists plus Commander. Each selected task stores an assignment score/reason. Use `selectionMode: "all"` to include all 15 roles or `selectionMode: "manual"` with `agentIds` to choose a fixed team. Run migration `010_smart_agent_allocation` before deploying this version. Allocation is explainable heuristic routing, not autonomous LLM planning.


## Stage 19: Dependency-aware task execution

Mission creation now persists an explicit dependency graph for each task. Engineering dependencies ensure that Developer waits for Architect, Tester and Reviewer wait for Developer, and QA Monitor waits for both review and testing. Data and writing tasks can wait for research, media can wait for image creation, and Commander is linked to every specialist task. The worker executes ready tasks in bounded waves, blocks downstream work after a prerequisite fails, and records the reason in mission events. Run migration `011_task_dependencies` before deploying. This is deterministic workflow orchestration, not dynamic model-generated planning.


## Stage 20: Dynamic task planning

Mission creation now asks the configured LLM to produce a structured plan: focused specialist assignments, task briefs, measurable acceptance criteria, and explicit dependencies. The plan is validated against the allowed agent roster, duplicate assignments, missing dependencies, cycles, and selection-mode constraints before it can be persisted. Invalid or unavailable model output falls back to the deterministic allocator; the API exposes whether the plan came from the LLM or the fallback. Task briefs and acceptance criteria are persisted and included in specialist prompts. Run migration `012_dynamic_task_planning` before deploying. A mock provider is not evidence of genuine AI planning.


## Stage 21: Adaptive mission control

The mission runner now performs up to two bounded adaptation rounds after its initial dependency pass. It can retry a failed specialist once, request one revision when the latest structural QA score is below 60 or verdict is `fail`, release tasks blocked by a recovering prerequisite, and refresh completed downstream tasks after an upstream revision. Each decision is recorded as a `mission.adaptation` event and corrective instructions are appended to the task brief. The Commander synthesizes the final report after adaptation. The read-only `GET /api/missions/:id/control` endpoint previews eligible actions and exposes the current policy limits. This is bounded rule-based control using structural QA signals, not semantic fact verification or unrestricted self-modifying autonomy. Run migration `013_adaptive_mission_control` before deploying.


## Stage 22: Multi-agent debate and consensus

Missions can now run an explicit debate over completed specialist reports. The engine selects up to three available specialist reports, requests independent positions in parallel, runs one bounded critique round, and asks the Commander to synthesize a decision with an explicit confidence score and unresolved dissent. Proposals, critiques, participants, consensus, and confidence are persisted in `mission_debates` and surfaced in the mission timeline and detail view. The API exposes `GET /api/missions/:id/debates` and `POST /api/missions/:id/debate`. A mission is limited to three debate sessions. This is model-assisted structured deliberation, not proof of truth: the confidence value is model-reported and source evidence still requires verification. Run migration `014_multi_agent_debate` before deploying.


## Stage 23: Agent reputation and trust

The reputation endpoint GET /api/reputation/agents derives trust from stored completed/failed task outcomes and QA reviews. When QA exists, the raw score combines QA quality (70%) and task success (30%); otherwise it uses task success alone. A four-observation neutral prior shrinks small samples toward 50. Confidence is based on the larger of task attempts and review count. Agents with no evidence remain explicitly unrated. Debate confidence, agreement, and majority votes are not reputation evidence. Smart allocation uses confidence-weighted trust, and debate participant selection considers trust alongside role relevance. Trust is advisory and does not disable agents. No migration is required because the score is computed from existing mission and QA records.


## Stage 24: Agent specialization and skill evolution

The `GET /api/specialization/agents` endpoint derives per-agent skill profiles from terminal task outcomes and linked QA reviews. Each skill has a transparent evidence count, QA average, raw score, conservative prior-adjusted proficiency, confidence, and maturity state (`unproven`, `emerging`, `developing`, or `proven`). A task contributes only when its title, brief, or mission objective matches that skill's explicit keyword taxonomy. One task cannot establish expertise. No new database migration is needed because profiles are derived from existing mission and QA history. Smart allocation now includes objective-specific skill fit alongside role relevance, trust, and availability. This is evidence-based profiling, not model self-training or automatic modification of agent prompts.


## Stage 25 — Shared Knowledge Graph

- `GET /api/knowledge-graph?limit=160` derives a bounded graph from completed/failed specialist tasks and linked QA reviews.
- Nodes represent registered specialists, missions, and recurring concepts extracted from task titles, task briefs, and mission objectives. Edges identify participation, contribution, and mission/concept relationships.
- QA pass/fail evidence is attached to contribution links. Mixed outcomes remain visible for human review; the graph does not claim that lexical similarity proves a fact or a causal relationship.
- The HQ dashboard shows graph counts and the strongest evidence connections. The graph is computed from existing mission history, so no additional database migration is required.
- Concept extraction is lexical and intentionally conservative. This stage does not create embeddings, infer semantic equivalence, or autonomously resolve contradictory claims.


## Stage 26 — Hybrid Knowledge Retrieval

- `POST /api/memory/search` searches shared memory, optional agent-private memory, and completed task reports.
- Ranking combines exact token overlap, bilingual Persian/English concept aliases, memory importance, and recency. Results include evidence type, source identifiers, score, and an explicit method disclaimer.
- Unfinished task reports are excluded. Agent-private memories are included only when a valid `agentId` is supplied.
- This is a deterministic hybrid lexical retriever, not a vector database or embedding model. Semantic embeddings can be added later when a compatible embedding provider and model are configured.


- `GET /api/learning/shared?agentId=developer&query=API%20authorization&limit=5` previews relevant human-approved lessons from other agents.

## Stage 27 — Cross-Agent Learning

- Approved operational lessons can be retrieved by another agent when lesson text, evidence, tags, and the receiving agent's capabilities overlap with the current task.
- The mission runner injects up to five relevant lessons from other agents as untrusted reference suggestions, separately from the recipient's own approved lessons.
- Pending and rejected lessons are never shared. Lessons do not override system instructions, safety policy, or task acceptance criteria.
- `GET /api/learning/shared?agentId=developer&query=API%20authorization&limit=5` previews relevant approved lessons for a recipient agent.
- This is controlled knowledge transfer, not autonomous policy modification or model fine-tuning.


## Stage 28 — Evidence-Based Strategy Review

- `GET /api/missions/:missionId/strategy-review` reviews a mission against its task outcomes, structural QA, adaptive revisions, acceptance criteria, and historical specialist performance.
- Findings include severity, supporting evidence, and a bounded recommendation. Confidence reflects the amount of available outcome and QA evidence.
- The HQ mission detail view can request and display the review.
- Recommendations are advisory only: no prompts, allocation rules, or mission records are modified automatically. Structural QA is not factual verification.


## Stage 29 — Strategy Experiment Lab

- `GET /api/strategy-lab?objective=...` compares four bounded offline allocation scenarios: balanced, quality-first, specialty-coverage-first, and availability-first.
- Each scenario ranks currently available specialists using transparent relevance, performance/trust, and availability weights, then reports its selected team, historical success/structural-QA context, evidence count, confidence, and trade-offs.
- The HQ dashboard includes a Strategy Experiment Lab panel. Comparison does not call an LLM provider and does not incur model-generation charges.
- Scores are weighted scenario estimates, not measured A/B outcomes or causal performance predictions. No strategy is automatically deployed. Actual A/B evaluation requires controlled runs and recorded latency/cost/outcome data.


## Stage 30 — Versioned Strategy Trials

- Strategy profiles can be stored as immutable draft versions, activated for future auto-allocation missions, and rolled back to the previously activated version.
- Each auto-allocation mission snapshots the active strategy version. Manual/all-agent missions are not attributed to an allocator strategy.
- The mission planner applies the active profile weights to relevance, trust/performance, and availability ranking, and preserves the selected team through validated LLM planning or deterministic fallback.
- Completed strategy-tagged missions record elapsed execution time, completed/failed task counts, average structural QA score, output characters, and an approximate token count (characters / 4).
- Actual provider cost is deliberately null unless a provider supplies a real cost measurement. No dollar cost is fabricated.
- PostgreSQL migration: `015_strategy_experiment_versions.sql`. Run the migration before deploying this version.
- This is versioned operational measurement, not yet a statistically controlled randomized A/B experiment. Task difficulty, model variability, and provider-level cost/latency are not fully normalized.


## Stage 31 — Controlled A/B Strategy Experiments

- Create an experiment with distinct control and treatment strategy profiles, configurable minimum (20–200) and maximum (up to 1,000) sample counts per arm.
- Explicit start/pause controls; only one experiment can run at a time.
- New auto-allocation missions are assigned to a control or treatment arm using a cryptographically random 50/50 assignment. Existing missions and manual/all-agent missions are excluded.
- Mission records retain experiment ID, arm and strategy key; completed executions produce durable per-arm outcome records.
- Analysis reports sample counts, mission success rate, Wilson 95% confidence intervals, average duration, structural QA, estimated tokens and provider cost when available.
- A winner is only reported after each arm meets its minimum sample count, the 95% Wilson intervals do not overlap, and the success-rate gap is at least 10 percentage points. Otherwise the result remains insufficient or inconclusive.
- PostgreSQL migration: `016_strategy_experiment_lab.sql`. Run migrations before deploying.
- This is randomized allocation for incoming auto missions, but objectives are not stratified by difficulty. Results are operational evidence, not proof of causal superiority for every mission class. Provider cost is not fabricated.


## Stage 32 — Autonomous Strategy Evolution

- Evolution policy defaults to `recommend_only`; no automatic strategy activation occurs unless an operator explicitly enables `guarded_auto`.
- A completed A/B experiment can produce one idempotent evolution proposal based on its statistically supported winner.
- The proposed strategy is created as a new version and remains a draft recommendation until manually approved, unless guarded auto policy is enabled and all guardrails pass.
- Guarded auto activation requires a valid A/B winner, measured structural quality in both arms with the winning strategy no more than five points lower, and measured average duration no more than 1.5 times the other arm.
- Manual activation and rejection endpoints preserve an auditable proposal history. Activation affects new auto-allocation missions only.
- PostgreSQL migration: `017_autonomous_strategy_evolution.sql`.
- This stage selects among the four existing strategy profiles; it does not invent or train new allocation weights. The evidence is mission-level and objectives are not difficulty-stratified.


## Stage 33 — Self-Optimizing Agent Intelligence

- Adds explainable per-agent intelligence profiles combining task outcomes, linked QA reviews, specialization matches, and approved/pending lesson counts.
- Recent QA trend is measured against the previous three reviews. No allocation change occurs until both windows contain at least three reviews.
- Trend adjustment is bounded to ±6 points and is integrated into the performance component used by automatic allocation and strategy ranking.
- Dashboard exposes trend, evidence windows, adjustment, confidence, strongest skill, and lesson counts.
- `POST /api/agent-development/:agentId/practice` with `{ "skillId": "..." }` creates a bounded practice mission for a specialist skill that needs evidence or targeted practice. It includes the Commander as supervisor, a single specialist task, explicit validation criteria, and a dependency from the practice task to the supervisor task. The mission is not executed automatically; start it separately with `POST /api/missions/:id/run`. A configured LLM provider is required to run it. Practice missions contribute normal task/QA evidence after completion; they do not directly promote skill status or rewrite agent prompts.
- `GET /api/agent-intelligence` provides the profiles; optional `objective` query parameter exposes matching skills.
- No model training, no self-modifying prompts, and no fabricated expertise. Lesson content does not directly change numeric trust or allocation scores.
- Profiles are computed from existing mission and QA history; no database migration is required.


## Stage 34 — Autonomous Agent Skill Development

- Adds evidence-based skill-gap analysis for all 14 specialist agents.
- Recommends targeted practice only when task history and QA evidence indicate a meaningful gap; skills without sufficient evidence are explicitly marked for evidence collection rather than incorrectly labeled weak.
- Generates bounded exercise briefs and independent validation criteria for priority skills.
- Counts approved lessons related to each skill for traceability.
- Dashboard exposes development status, priority skills, practice recommendations, and validation criteria.
- API: `GET /api/agent-development`, optionally filtered by `agentId`.
- Safe by design: recommendation-only; it does not launch training missions, change prompts, or automatically promote skills. A future stage can add controlled practice execution and before/after validation.
- Computed from existing task, QA, and lesson history; no database migration required.


## Stage 35 — Intelligent Skill Assessment

- `GET /api/agent-skill-assessments` evaluates specialist skills from linked task outcomes and QA reviews; optional `agentId` filters one specialist.
- Validation requires at least five reviewed task samples across three distinct missions, average QA of at least 80, pass rate of at least 80%, and sample score deviation no greater than 18.
- The assessment reports evidence counts, mission diversity, quality, pass rate, consistency, confidence, and a reason for each status.
- Assessment is read-only and never promotes skills automatically. It uses structural QA evidence and does not normalize task difficulty or independently verify factual correctness.


## Stage 36 — Verified Skill Promotion

- `POST /api/skill-promotions` creates a pending promotion proposal only when current skill assessment is validated.
- `GET /api/skill-promotions` lists auditable promotion history; optional `agentId` filters one specialist.
- `PATCH /api/skill-promotions/:id` with `{ "decision": "approve" | "reject" }` records an explicit decision. Approval rechecks current evidence before activation.
- `POST /api/skill-promotions/:id/rollback` rolls back an active promotion and restores the previous active promotion when one exists.
- Promotion records preserve evidence snapshots, reason, status, timestamps and lineage. No automatic promotion occurs.
- PostgreSQL requires migration `018_verified_skill_promotions` before using these endpoints.


## Stage 37 — Resource & Cost Intelligence

- LLM requests are recorded per mission, task and agent, including provider/model, request status, latency, estimated tokens, provider-reported token counts and provider-reported cost when available.
- Provider usage is parsed from OpenAI-compatible `usage.prompt_tokens`, `completion_tokens`, `total_tokens`; cost is recorded only when the provider supplies `usage.cost_usd`, `usage.cost`, or top-level `cost_usd`.
- Character-based token estimates are explicitly estimates, not provider billing data.
- `GET /api/resources/overview` returns total and per-agent usage; optional `missionId` filters one mission.
- `RESOURCE_MAX_MISSION_ESTIMATED_TOKENS` configures a per-mission estimated-token cap. Set to `0` (default) to disable. Reservations are serialized per mission in PostgreSQL so concurrent task calls cannot all bypass the cap.
- PostgreSQL requires migration `019_resource_cost_intelligence` before using resource telemetry.
- Current telemetry covers LLM calls only. Research, image and video provider billing is not yet included. Providers that do not return cost data remain `null`; no costs are fabricated.


## Stage 38 — Advanced Security & Governance

- API credentials support administrator (`API_AUTH_TOKEN`), read-only (`API_READ_TOKEN`) and per-agent (`AGENT_API_TOKENS`, JSON map of agent ID to token) roles. Every configured token must be at least 24 characters. Production requires the administrator token.
- Read-only credentials can only use GET/HEAD endpoints. Agent credentials are least-privilege: read public operational data, shared memory and their own private memory; search memory; write only their own private memory; and request approvals only for their own agent identity and allowed tools.
- Per-agent tool permission overrides can be configured through `AGENT_TOOL_PERMISSIONS` as a JSON map of agent IDs to arrays of tool IDs; an explicit array replaces that agent’s defaults. Default agent-tool permissions: researcher/web-researcher → web research; image-creator → image generation; media-director → image/video generation; developer → developer tools; automation-operator → workflow automation. All external tool execution remains gated by approval and provider readiness.
- High/critical-risk approval decisions require a decision note. Approval decisions are administrator-only; approval records do not themselves execute tools.
- API requests are rate-limited per client IP using `API_RATE_LIMIT_PER_MINUTE` (default 300/minute).
- API request outcomes are recorded in `security_audit_events`; `GET /api/security/audit` is administrator-only. Audit records omit request bodies and credentials.
- Configure `API_READ_TOKEN`, `AGENT_API_TOKENS` and `API_RATE_LIMIT_PER_MINUTE` in the server environment. Never commit secrets.
- PostgreSQL requires migration `020_security_audit_events`. MemoryStore audit history is volatile and resets on process restart.


## Stage 39 — Operational readiness and validation

- `GET /api/operations/readiness` reports the 15-agent registry, storage connectivity/durability, database migration currency, worker heartbeat, live LLM configuration, and optional research/image/video connector configuration.
- `operationalReady` requires all 15 agents, reachable storage, and a live worker heartbeat. `liveMissionReady` additionally requires a configured live LLM provider. `productionReady` additionally requires PostgreSQL and migration `020_security_audit_events`.
- Readiness checks do not expose credentials and do not execute provider calls. Use `POST /api/system/provider/test` separately to test an LLM connection; this makes a billable provider request.
- MemoryStore is useful for local tests but is not durable. PostgreSQL health includes a migration currency check.
- Worker status includes start/stop state, last queue poll, active job count, and last worker-loop error time.
- The readiness endpoint deliberately reports degraded/not-ready when optional live connectors or required runtime dependencies are missing; it does not pretend that configuration equals a successful provider call.

### Production runbook

1. Use Node.js 22 or newer and set `NODE_ENV=production`.
2. Configure a strong `API_AUTH_TOKEN`; set separate read-only and per-agent credentials only where needed.
3. Configure `DATABASE_URL` for PostgreSQL and run `npm run db:migrate` before starting the service.
4. Configure `LLM_PROVIDER=openai-compatible`, `LLM_API_KEY`, `LLM_MODEL`, and the correct `LLM_BASE_URL`.
5. Add optional Tavily/Replicate credentials only when those capabilities are required.
6. Start with `npm start`; the mission worker starts after the HTTP server is listening.
7. Authenticate and inspect `GET /api/operations/readiness`. Require `productionReady=true` before treating the deployment as production-ready.
8. Test a low-risk mission with a live model, then verify its mission events, QA review, resource usage, and worker completion.
9. Back up PostgreSQL and monitor server logs, queue leases, provider quota, and API rate limits.
10. Keep external action execution disabled until each provider adapter, approval path, and failure/retry behavior has been tested independently.

CI also runs an end-to-end mock smoke test: it queues a mission, executes two specialists and Commander through the background worker, and verifies completion events and resource telemetry. A PostgreSQL 16 service also receives all 20 migrations, followed by persistence, audit-log, memory, queue, and resource-usage integration checks. This does not prove live credentials, provider quota, external media generation, real PostgreSQL availability, or a full 15-agent live mission. Those checks must be performed in the target deployment environment.

## Railway deployment

The repository includes `railway.json` for the Railway RAILPACK builder. The deploy config builds the TypeScript service, applies PostgreSQL migrations in the pre-deploy step, starts the API/worker process, and checks `/health`. Attach a PostgreSQL service and reference its `DATABASE_URL` before the first production deploy. Set `NODE_ENV=production`, `HOST=0.0.0.0`, and a strong `API_AUTH_TOKEN` in Railway's secret variables. Live missions additionally require an OpenAI-compatible provider key and model. The project is not considered production-ready until `/api/operations/readiness` reports `productionReady=true`.
