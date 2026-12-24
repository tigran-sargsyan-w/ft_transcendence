# Team quick start — Vault-backed development

**New to the Vault startup? Start here.** All commands below run from the repository root. This workflow is designed for an **Ubuntu 26.04 (amd64)** development host with Docker access as a non-root user. Other hosts need a separately verified setup.

## 1. My Vault environment is already initialized

Keep using the **same repository directory and Docker environment** as before.
If upgrading from the old public configuration layout, follow the
[configuration migration guide](development/env-configuration.md) **before**
updating your branch. After updating and preserving the local configuration:

```bash
make up
make health
```

Open the URL printed by `python3 -m scripts.dev.configuration origin` in the browser configured on that host. The public settings are in `config/.env`; do not create a root `.env` for this workflow.

If Vault is **sealed** (typically after a reboot), use `make recover` in an interactive terminal and enter **two different Shamir shares** into the hidden Vault CLI prompts. Then run `make health` again. Do **not** run `make initialize` to recover a sealed Vault.

## 2. This is a completely new Ubuntu VM

For optional GitHub sign-in, [configure the OAuth app](../README.md#github-oauth-setup) before initialization. Local password sign-in works with the default empty client ID.

```bash
make initialize  # First install: prerequisites, images and guarded stages
make health      # Read-only verification
```

Git, GNU Make and Python 3 must be present to obtain the repository and invoke this
command. Invocation authorizes the guarded provisioning stages; normal sudo
authentication may still be required. If Docker group access changes, log out
and back in before retrying. Do not run the initializer with sudo.

`make initialize` creates `config/.env` from the tracked `config/.env.example`
only for a new installation when the local file is absent. It keeps existing
settings and refuses automatic defaults when prior installation state is detected.
It then sets up the local host, Vault, PostgreSQL, roles, migrations and application.
The prior first-install workflow was verified in issue #198; the new configuration
layout requires its own fresh-VM acceptance. It is **not** routine startup.
Ask the infrastructure owner if a step fails; do not retry by deleting Docker volumes.

Vault uses **Shamir 2-of-3**. Initialization stores sensitive recovery material under `~/.local/state/transcendence/dev/private/`. Securely back up the shares **outside the VM** and never share the root token or shares in Git, Discord, screenshots or logs. Each independent installation creates its **own** Vault material; a Git clone does not contain recovery keys.

## 3. I have an older, pre-#115 Docker installation

**Stop and coordinate a cutover with DevOps.** The guarded startup checks existing Docker identities, Compose provenance and persistent volumes. `git pull` alone does **not** migrate an old environment, and `make initialize` is not a safe replacement for an existing installation. A separate clean VM may be the simplest onboarding option.

## 4. After a Git update: what `make up` does NOT do

`make up` resumes existing containers. To run supported code changes after a pull,
start with a healthy installation, coordinate downtime, verify backups and stop editing.
Review the [refresh prerequisites](../COMMANDS.md#full-development-refresh) first.

```bash
make refresh
make health
```

Refresh rebuilds application images and recreates services. It cannot apply migrations,
rotate credentials or roll back automatically. If blocked by a schema or identity
mismatch, stop and follow the [maintenance procedure](../COMMANDS.md#d-after-pulling-changes--migrations).

## Useful commands

Use `make help` for common tasks and the [command reference](../COMMANDS.md) for all modes.
The optional [Vault UI](dev-vault-ui-on-demand.md) and [Prisma Studio](dev-prisma-ui-on-demand.md)
have separate gateways. Close them after use. For demonstrations, use `make demo-seed` for [test users](dev-demo-user-seeding.md)
and `make demo-up` for [disposable infrastructure](../demo-lab/README.md).

| Command | Purpose |
| --- | --- |
| `make up` | Normal startup of a prepared and unsealed environment |
| `make recover` | Restore an existing sealed Vault with two operator-entered shares |
| `make health` | Read-only end-to-end health report |
| `make check-all` | Read-only readiness check |
| `make plan` | Read-only inventory and pending work |
| `./scripts/bootstrap.sh --help` | List operator-only maintenance steps |

Optional database browsing: `make prisma-ui-enable` opens access to
Prisma Studio at the configured local HTTPS URL (default `https://localhost:5555/`).
Use `make prisma-ui-status` to inspect it and `make prisma-ui-disable` when
finished. See [Prisma Studio administration](dev-prisma-ui-on-demand.md).

**Never use** `docker compose down -v`, `make clean`, `vault operator init`, or arbitrary `docker compose up --force-recreate` to fix a failed startup. Stop and inspect the failing `--check-*` stage first.

**More detail:** [Team command reference](../COMMANDS.md) · [Developer onboarding](dev-getting-started.md) · [Reboot recovery](dev-reboot-recovery.md).
