# Agent Army HQ

A provider-agnostic multi-agent orchestration platform designed for a 15-agent autonomous team.

## Project status

**Foundation scaffold** — the repository and initial TypeScript service skeleton are being established. Agent execution is not yet enabled until an LLM provider is configured and the orchestration flow is tested.

## Planned architecture

- **Commander** — receives missions, decomposes them, delegates work, and consolidates results.
- **Agent registry** — defines 15 specialist roles and their capabilities.
- **Orchestrator** — schedules tasks, tracks dependencies, retries recoverable failures, and enforces budgets.
- **Provider adapter** — supports configurable LLM providers through environment-based credentials.
- **Tool gateway** — controlled access to MCP and external tools.
- **Approval and audit** — human approval for sensitive actions and an immutable activity trail.
- **Persistence** — mission, task, agent, and event storage.
- **Dashboard API** — status, mission history, and agent observability.

## Development principles

1. Never commit API keys or secrets.
2. External, destructive, or costly actions require explicit policy checks and, where configured, human approval.
3. Enforce per-mission limits for tokens, time, retries, and tool calls.
4. Start with a tested end-to-end flow, then scale the same runtime to all 15 registered roles.
5. Keep provider integrations replaceable; credentials are supplied through environment variables.

## Getting started

Requirements: Node.js 20+ and npm.

```bash
npm install
cp .env.example .env
npm run dev
```

The initial service exposes a health endpoint at `GET /health`.

## Configuration

See [`.env.example`](.env.example). Do not put real credentials in Git.
