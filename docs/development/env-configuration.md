# Public development configuration

## File layout and security boundary

| File | Purpose | Git |
| --- | --- | --- |
| `config/.env.example` | Shared public defaults with an empty GitHub Client ID | Tracked |
| `config/.env` | Active, operator-local public settings | Ignored |

No root dotenv is required. The strict Python configuration loader accepts only
its explicit public schema (domain, ports, session lifetime, secure-cookie policy
and optional public GitHub Client ID). It does not source shell code, expand
variables or accept arbitrary credential keys. Compose still receives validated
public values explicitly; implicit dotenv loading remains disabled.

Runtime secrets (database and Grafana credentials, OAuth Client Secret and 2FA
encryption key) remain in Vault; sensitive bootstrap/recovery material stays in
its protected local state. Never add those values to either dotenv file. The
layout addresses the subject's dotenv filenames and Git-exclusion requirement
while preserving the Cybersecurity Major's isolated Vault storage. The literal
credential-storage interpretation must still be confirmed with school staff;
this guide is not an assertion of formal evaluation acceptance.

## New installation

The default `GITHUB_CLIENT_ID=` enables local sign-in only. For GitHub sign-in,
follow the [OAuth setup steps](../../README.md#github-oauth-setup) before
initialization. Set the public ID in `config/.env` and provide the matching
Client Secret at the hidden Vault provisioning prompt.

From the trusted checkout on a supported native Ubuntu VM, run `make initialize`.
When `config/.env` is missing, initialization validates the template and checks
for previous local bootstrap state, legacy configuration and managed Docker
containers, volumes and networks. Unavailable inventory or evidence of an
existing installation prevents automatic defaults. After obtaining local Docker
access and under the startup lock, it creates a complete local file with mode
`0600`, without replacing an existing file. Existing valid files are retained.

To intentionally customize public settings before a first installation, explicitly
prepare and validate the local file first:

```sh
python3 -B - <<'PY'
from scripts.dev import configuration
configuration.prepare_local()
PY
```

Edit `config/.env` locally, then validate with
`python3 -m scripts.dev.configuration`. Do not use this template preparation
as a recovery method on an existing installation whose settings are unknown.

## One-time migration of an existing guarded installation

This changes only the configuration layout. Use the same checkout directory,
operator and local Docker environment. Do not stop or recreate containers, rotate
credentials, reset Vault or delete resources just to migrate the file.

### Before updating the checkout

If `config/development.env` is still the active configuration, preserve its actual
working-tree contents, including any local customizations, outside the checkout.
Coordinate with the infrastructure owner if the checkout has uncommitted changes.
Run from the repository root, using the old configuration loader:

```sh
backup_dir="$(mktemp -d "$HOME/ft-env-migration.XXXXXX")"
chmod 700 "$backup_dir"
python3 -B - "$backup_dir" <<'PY'
import os
import sys
from pathlib import Path
from scripts.dev import configuration as cfg

legacy = cfg.ROOT / "config" / "development.env"
text, _ = cfg.read_source(legacy)
expected = cfg.from_text(text)
backup = Path(sys.argv[1]) / "previous-public.env"
with os.fdopen(os.open(backup, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600),
               "w", encoding="utf-8") as output:
    output.write(text)
    output.flush()
    os.fsync(output.fileno())
if cfg.load(backup) != expected:
    raise SystemExit("ERROR: Configuration backup verification failed")
print("PASS: Previous public configuration preserved")
PY
```

Continue only after the backup verification passes. Keep the backup path for the
next step. Inspect `git status --short --branch`; preserve any other local work.
If the old tracked file was customized, resolve that local change explicitly
with the team after confirming the backup, before pulling the reviewed update.
Do not use a destructive reset or blindly overwrite local changes.

### After updating the checkout

After the reviewed #217 update is present, restore the saved settings into the
new local file with the new loader. Use the same shell and backup directory,
or set `backup_dir` to the verified directory from the previous step.

```sh
python3 -B - "$backup_dir" <<'PY'
import sys
from pathlib import Path
from scripts.dev import configuration as cfg

backup = Path(sys.argv[1]) / "previous-public.env"
expected = cfg.load(backup)
if cfg.prepare_local(source=backup) != expected or cfg.load() != expected:
    raise SystemExit("ERROR: Local configuration differs; inspect it privately")
print("PASS: Effective configuration preserved")
PY
```

This never overwrites an existing local file. If it differs, stop and review the
settings rather than selecting new defaults. Leave the backup in protected
storage until acceptance is complete. If the checkout has already been updated
without a backup, recover the actual previous settings from a trusted copy or
known deployed revision **only if** you can establish that there were no local
customizations. Otherwise coordinate recovery with the infrastructure owner.

Verify the layout and health:

```sh
git check-ignore -v config/.env
git ls-files -- config/.env config/.env.example
python3 -m scripts.dev.configuration
make health
make start
make health
```

The ignore check must identify `config/.env`; only `config/.env.example` should
appear in the tracked-file listing. No runtime change is required when the
public values are unchanged. Keep deployment maintenance separate from migration.

## Ongoing operation and tests

`make start`, `make recover`, `make health`, `make plan` and `make refresh` require
valid local configuration. They do not create it or silently fall back to the
template. Restore the known configuration if it is missing or invalid. A Git
update to the template does not update the local file automatically. Compare
changes explicitly and coordinate endpoint, TLS or authentication cutovers before
editing active values; the file is not a live reload mechanism.

Offline `make test` and CI validate the tracked public template and generate
synthetic configuration inside private test snapshots. They do not need or copy
the operator's dotenv or Vault secrets. Live checks use the actual checkout
and local configuration. See the [Unified Test Runner](unified-test-runner.md).
