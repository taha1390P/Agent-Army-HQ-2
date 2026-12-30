# Production Operations Runbook

## Runtime requirements

- Node.js 22 or newer.
- PostgreSQL 14 or newer for durable production state.
- A reachable OpenAI-compatible LLM endpoint with valid account quota.
- Network egress to each optional provider only when that capability is enabled.

## Required environment

Set `NODE_ENV=production`, `API_AUTH_TOKEN` (at least 24 characters), `DATABASE_URL`, `LLM_PROVIDER=openai-compatible`, `LLM_API_KEY`, `LLM_BASE_URL`, and `LLM_MODEL`. Keep all credentials in the deployment platform's secret manager. Never commit `.env`.

Optional capabilities:
- `API_READ_TOKEN`, `AGENT_API_TOKENS`, `AGENT_TOOL_PERMISSIONS`
- `WEB_RESEARCH_API_KEY` for Tavily
- `REPLICATE_API_TOKEN` for image/video generation
- `RESOURCE_MAX_MISSION_ESTIMATED_TOKENS` for a per-mission estimated-token ceiling

## Deployment sequence

1. Install dependencies with Node.js 22: `npm ci` when a lockfile is present, otherwise `npm install`.
2. Run `npm run typecheck`, `npm test`, `npm run test:smoke`, `npm run build`, and `npm run db:migrate` plus `npm run test:postgres` against a disposable PostgreSQL database.
3. Configure PostgreSQL and verify network access.
4. Run `npm run db:migrate` before deploying the new application version. Railway runs this automatically through the configured pre-deploy command.
5. Start with `npm start`. The HTTP service starts first, then its background mission worker.
6. Authenticate and query `GET /api/operations/readiness`.
7. Do not mark the deployment production-ready unless `productionReady` is true.
8. Test a low-risk mission with a live model, then verify the task timeline, QA review, resource usage and final mission state.

## Readiness meanings

- `operationalReady`: all 15 agent identities exist, storage is reachable, and the worker is running with a fresh poll/lease heartbeat.
- `liveMissionReady`: operational readiness plus a configured live OpenAI-compatible provider. A configuration check is not a successful live provider test.
- `productionReady`: live mission readiness plus PostgreSQL and all 20 registered migrations.
- Optional connector checks report whether keys are configured. They do not execute external calls.
- `externalActionsEnabled` remains false. Approval records are not proof that external action adapters are production-enabled.

## Incident checks

- Worker not running: inspect process logs, database connectivity and queue polling errors; restart only after confirming the prior process has stopped.
- Migration pending: back up the database, run `npm run db:migrate`, then recheck readiness.
- Provider errors: verify base URL, model access, API quota and network egress. Never paste secrets into tickets or logs.
- Queue retries: inspect mission events, lease renewal errors and provider timeouts before manually retrying.
- Cost spike: inspect `GET /api/resources/overview`, set a non-zero `RESOURCE_MAX_MISSION_ESTIMATED_TOKENS`, and review provider-reported cost separately from estimated tokens.

## Backup and recovery

Back up PostgreSQL using the database provider's supported backup/PITR process. Test restoration to a separate database periodically. The in-memory store is non-durable and must not be used as the production persistence layer.

## Validation boundary

CI proves the checked-in code passes deterministic tests, type checking and compilation. It does not prove that production credentials, provider quota, PostgreSQL, network egress, image/video jobs or all 15 live agents work in the deployment environment. Those require a controlled deployment smoke test.
