# Security Policy

Never commit API keys, access tokens, passwords, private keys, or production connection strings. Use local environment variables or your deployment platform's secret manager. If a secret is committed, revoke and rotate it immediately.

This scaffold does not execute shell commands, browse websites, invoke MCP tools, or perform external actions. Keep those capabilities disabled until authentication, scoped permissions, audit logging, budget limits, and an approval workflow are implemented.

Do not publish exploitable vulnerabilities in public issues. Contact the repository owner privately with reproduction steps and impact.
