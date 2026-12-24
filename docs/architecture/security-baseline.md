# Security Baseline

These boundaries apply to the local development stack.

## Credentials and secrets

- Never store passwords in plaintext.
- Never commit real secrets, tokens, API keys, private keys, or credentials.
- Development runtime secrets are delivered through Vault and protected local bootstrap state. Neither the tracked `config/.env.example` nor the ignored `config/.env` accepts secret settings. See [configuration workflow](../development/env-configuration.md).
- Keep isolated test credentials and any standalone local configuration separate from the guarded deployment.
- Secret rotation must not require changing business logic.

## Validation and authorization

- Validate untrusted input on the backend even when frontend validation exists.
- Authorization decisions are enforced server-side.
- Never trust client-supplied ownership, role, score, permission, or identity claims without verification.
- Use allow-lists and explicit validation where practical.

## Transport

Connections from browsers, scripts, or external APIs to the backend must use HTTPS in the final deployed application. Internal container/service communication may follow the deployment design while preserving the project's security requirements.

## Authentication

- Authentication failures should avoid leaking sensitive implementation details.
- Password verification uses a suitable password-hashing function rather than reversible encryption.
- Session/token credentials must be treated as secrets.
- Sensitive authentication endpoints should be designed with rate limiting/brute-force resistance in mind.

## Logging

Do not log:

- plaintext passwords
- password hashes
- authentication tokens/session secrets
- API keys
- private keys
- full secret-bearing environment variables

Security-relevant events should be loggable without exposing the protected value itself.

## Data access

- Apply least privilege when configuring application/database/service credentials.
- Keep privileged administrative functionality separate from normal user capabilities.
- Database access must not bypass module/business authorization rules merely because the caller can reach a repository.

## Infrastructure controls

The [Nginx gateway](nginx-routing.md) terminates HTTPS and applies
[ModSecurity with the OWASP Core Rule Set](../development/waf-modsecurity.md).
NestJS validates sessions, request bodies and permissions behind the gateway.

[Vault Agents](vault-secret-delivery.md) use scoped AppRoles and render
credentials for their consumers. The [Docker proxy](collector-contract.md#security)
limits Collector access to the Docker API. Neither the proxy nor the Collector
publishes a host port in the application stack.
