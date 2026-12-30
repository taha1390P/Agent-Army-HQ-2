# Architecture

## Runtime boundaries

- HTTP API: Fastify routes validate input and expose agent and mission resources.
- Agent registry: static, version-controlled definitions for the 15 specialist roles.
- Orchestration: bounded worker pool, task lifecycle tracking, and mission result aggregation.
- LLM adapter: OpenAI-compatible chat-completions transport or an explicitly selected deterministic mock.
- Storage: in-memory development store. It is intentionally not presented as durable persistence.

## Mission lifecycle

`queued -> running -> completed | failed`

Each mission creates one task per selected agent. The runner executes at most four tasks concurrently. A task failure is captured independently so one failed specialist does not prevent other tasks from finishing.

## Provider setup

Set `LLM_PROVIDER=openai-compatible`, `LLM_API_KEY`, and `LLM_MODEL`. Set `LLM_BASE_URL` for a compatible endpoint. The mock provider is only for local integration checks and must not be used for production decisions.

## Current limitations

- Missions and agent state are in memory and disappear on restart.
- No browser, shell, MCP, or media tools are connected yet.
- No human-approval workflow is implemented yet; external actions are disabled.
- Mission summaries are deterministic aggregation, not a separate Commander model call.
- Authentication, multi-user isolation, persistent queues, and observability are future milestones.
