"""Unified native Linux test entry point. Run with python3 -m scripts.testing.runner."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import signal
import stat
import subprocess
import tempfile
import sys
import time
import uuid

from .execution import Docker, ExecutionError, clean_environment, execute
from .reporting import ReportError, counts
from .progress import SuiteProgress
from .snapshot import SnapshotError, copy_snapshot, test_inventory
from .suites import PLATFORM_EXCLUSION, PROFILES, select

ROOT = Path(__file__).resolve().parents[2]
PG = "postgres:18-bookworm"
WAF = "owasp/modsecurity-crs:4.30.0-nginx-202611090911"
PROM = "prom/prometheus:v3.15.0"
NODE_COMPONENTS = {"frontend": "frontend", "backend": "backend", "collector": "services/collector"}
LIVE = (("live-health", "--health-report"), ("live-check-all", "--check-all"))


class Runner:
    def __init__(self, root, profile, report_dir, temp, run_id, *, started_at=None):
        self.root, self.profile, self.report_dir = root, profile, report_dir
        self.temp, self.run_id = temp, run_id
        self.source = temp / "source"
        self.template_config = temp / "public-template.env"
        home = temp / "home"
        home.mkdir(mode=0o700)
        self.env = clean_environment(home, run_id)
        self.docker = Docker(self.source, self.env, run_id)
        self.ready = False
        self.built = {}
        self.build_errors = {}
        started_at = started_at if started_at is not None else datetime.now(timezone.utc)
        self.report = {"schema": 1, "run_id": run_id, "profile": profile,
                       "started_at": started_at.astimezone(timezone.utc).isoformat(),
                       "finished_at": None,
                       "status": "running", "provenance": None, "results": [],
                       "platform_exclusions": [PLATFORM_EXCLUSION] if profile in ("all", "full", "infra") else [],
                       "cleanup_errors": [], "live_deployed_revision_verified": False}
        self.log = report_dir / "preflight.log"
        self.current_counts = None
        self.progress = None

    def save(self):
        tmp = self.report_dir / "report.tmp"
        tmp.write_text(json.dumps(self.report, indent=2) + "\n", encoding="utf-8")
        tmp.chmod(0o600)
        tmp.replace(self.report_dir / "report.json")

    def cmd(self, argv, *, cwd=None, env=None, timeout=300, kind=None):
        rc, output = execute([str(x) for x in argv], cwd=cwd or self.source,
                             env=self.env if env is None else env, log=self.log, timeout=timeout)
        if kind:
            try:
                self.current_counts = counts(kind, output)
            except ReportError:
                if rc == 0:
                    raise
            if self.current_counts and (self.current_counts["failed"] or self.current_counts["skipped"]):
                raise ExecutionError("Test failures, cancellations or unexpected skips; see suite log")
        if rc:
            raise ExecutionError(f"Command failed (exit {rc}): {Path(argv[0]).name}")

    def build(self, key, context, dockerfile=None):
        if key in self.build_errors:
            raise ExecutionError(f"Image preparation failed earlier: {key}")
        if key not in self.built:
            tag = self.docker.image(key)
            args = ["docker", "build", "--label", self.docker.label, "--tag", tag]
            if dockerfile:
                args.extend(["--file", str(dockerfile)])
            try:
                self.cmd([*args, str(context)], timeout=1200)
            except (ExecutionError, ReportError):
                self.build_errors[key] = True
                raise
            self.built[key] = tag
        return self.built[key]

    def ensure_image(self, image):
        if self.docker.call("image", "inspect", image, check=False).returncode:
            self.cmd(["docker", "pull", image], timeout=600)

    def node_image(self, component):
        path = self.source / NODE_COMPONENTS[component]
        if not (path / "package-lock.json").is_file():
            raise ExecutionError(f"Missing {component} lockfile")
        return self.build(component, path, self.source / "infra/docker/testing/Node.Dockerfile")

    def node(self, component, *argv, kind=None, network="none", environment=(), timeout=300):
        image = self.node_image(component)
        args = [*self.docker.flags(), "--network", network, "--init"]
        for value in environment:
            args.extend(["--env", value])
        self.cmd([*args, image, *argv], kind=kind, timeout=timeout)

    def infra(self, *argv, kind=None, config=False, pythonpath="/repo", timeout=300):
        image = self.build("infra", self.source / "infra/docker/testing")
        args = [*self.docker.flags(), "--network", "none", "--read-only", "--init",
                # Offline tests execute disposable mock tools from tempfile directories.
                "--tmpfs", "/tmp:rw,exec,nosuid,nodev,size=256m,mode=1777",
                "--tmpfs", "/home/runner:rw,nosuid,nodev,size=128m,uid=10001,gid=10001,mode=0700",
                "--env", f"PYTHONPATH={pythonpath}", "--env", "DOCKER_HOST=unix:///nonexistent-test-daemon.sock",
                "--mount", f"type=bind,src={self.source},dst=/repo,readonly"]
        if config:
            args.extend(["--mount", f"type=bind,src={self.template_config},dst=/public-template.env,readonly"])
        self.cmd([*args, image, *argv], kind=kind, timeout=timeout)

    def unittest(self, folder):
        self.infra("python", "-m", "scripts.testing.unittest_report", "discover", "-s", folder, "-p", "test_*.py", "-v", kind="unittest")

    def e2e(self):
        # Prepare images before starting the private database; no published ports.
        self.node_image("backend")
        self.ensure_image(PG)
        net = "ft-test-e2e-" + self.run_id
        name = net + "-pg"
        self.docker.call("network", "create", "--internal", "--label", self.docker.label, net)
        self.cmd(["docker", "run", "--rm", "--pull", "never", "-d", "--label", self.docker.label,
                  "--name", name, "--network", net, "--network-alias", "postgres",
                  "--tmpfs", "/var/lib/postgresql:rw,mode=1777",
                  "--env", "POSTGRES_USER=transcendence_e2e", "--env", "POSTGRES_PASSWORD=e2e_test_only",
                  "--env", "POSTGRES_DB=transcendence_e2e", PG])
        try:
            self.docker.wait_postgres(name)
            self.node("backend", "sh", "-ec", "./node_modules/.bin/prisma migrate deploy && exec npm run test:e2e -- --no-file-parallelism",
                      network=net, environment=("DATABASE_URL=postgresql://transcendence_e2e:e2e_test_only@postgres:5432/transcendence_e2e?schema=public",),
                      kind="vitest", timeout=900)
        finally:
            # Per-run global cleanup also covers interruption before this block.
            self.docker.remove_owned("container", name)
            self.docker.remove_owned("network", net)

    def graph(self):
        source = self.source / "services/graph-engine"
        image = self.build("graph-engine", source)
        self.cmd([*self.docker.flags(), "--network", "none", "--read-only", "--user", "10001:10001",
                  "--tmpfs", "/tmp:rw,nosuid,nodev,size=128m,mode=1777", "--env", "HOME=/tmp",
                  "--env", "PYTHONPATH=/app", "--env", "PYTHONDONTWRITEBYTECODE=1",
                  "--mount", f"type=bind,src={source / 'tests'},dst=/app/tests,readonly",
                  "--mount", f"type=bind,src={source / 'fixtures'},dst=/app/fixtures,readonly", "--workdir", "/app",
                  image, "python", "-m", "pytest", "-q", "-p", "no:cacheprovider", "tests"], kind="pytest")

    def static(self):
        self.infra("bash", "-euo", "pipefail", "-c", r'''
            bash -n scripts/bootstrap.sh
            bash -n scripts/install-deps.sh
            for script in infra/vault/scripts/*.sh infra/vault/server/*.sh; do
                if head -n 1 "$script" | grep -q bash; then bash -n "$script"; else sh -n "$script"; fi
            done
            python -c 'import ast,pathlib; paths=sorted(pathlib.Path("infra/postgres").glob("*.py")); assert paths; [ast.parse(p.read_text(encoding="utf-8"),filename=str(p)) for p in paths]'
            # Preserve the former CI's explicit Vault bytecode compilation checks
            # without writing __pycache__ into the read-only source snapshot.
            python -c 'import sys; from pathlib import Path; [compile(p.read_bytes(), str(p), "exec", dont_inherit=True) for p in map(Path, sys.argv[1:])]' \
                infra/vault/scripts/rotate-approle.py \
                infra/vault/scripts/test_rotate_approle.py \
                infra/vault/cleanroom/preflight.py \
                infra/vault/scripts/check-readiness.py \
                infra/vault/scripts/test_check_readiness.py \
                infra/vault/scripts/dev-unseal.py \
                infra/vault/scripts/dev_unseal_workflow.py
            for dashboard in infra/monitoring/grafana/dashboards/*.json; do python -m json.tool "$dashboard" >/dev/null; done
            export FT_DEV_TLS_DIR=/tmp/ft-test-tls POSTGRES_USER=transcendence_ci POSTGRES_DB=transcendence_ci POSTGRES_PASSWORD=placeholder_for_ci_only
            python -m scripts.dev.configuration compose -f compose.yml config --quiet
            python -m scripts.dev.configuration compose --profile "*" -f compose.yml config --quiet
            python -m scripts.dev.configuration compose -f compose.yml config --services | grep -qx graph-engine
            docker compose --env-file /dev/null --profile "*" -f infra/vault/server/compose.yml config --quiet
        ''')

    def prometheus(self, *args):
        self.ensure_image(PROM)
        self.cmd([*self.docker.flags(), "--network", "none", "--read-only",
                  "--tmpfs", "/tmp:rw,nosuid,nodev,noexec,size=32m",
                  "--tmpfs", "/prometheus:rw,nosuid,nodev,noexec,size=16m",
                  "--mount", f"type=bind,src={self.source / 'infra/monitoring/prometheus'},dst=/etc/prometheus,readonly",
                  "--entrypoint", "/bin/promtool", PROM, *args])

    def dispatch(self, name):
        if name == "infra-preflight":
            self.infra("sh", "-ec", r"""
                test "$(id -u)" -ne 0
                test -w "$HOME" && test -w /tmp
                test ! -w /repo
                test ! -e /var/run/docker.sock && test ! -e /run/docker.sock
                python --version && node --version && docker compose version
                openssl version && command -v certutil && command -v make
                command -v bash && command -v git && command -v flock
                probe=$(mktemp /tmp/ft-test-exec.XXXXXX)
                trap 'rm -f -- "$probe"' EXIT
                printf '%s\n' '#!/bin/sh' 'exit 0' > "$probe"
                chmod 700 "$probe"
                "$probe" || {
                    echo 'ERROR: temporary test executables cannot run' >&2
                    exit 1
                }
                echo 'PASS: temporary mock executable can run'
                echo 'PASS: offline test toolchain and isolation preflight'
            """)
        elif name == "runner":
            self.unittest("tests/runner")
        elif name == "frontend-tests":
            tests = sorted(str(p.relative_to(self.source / "frontend")) for p in (self.source / "frontend/tests").rglob("*.test.mjs"))
            if not tests:
                raise ExecutionError("No frontend tests discovered")
            self.node("frontend", "node", "--no-experimental-strip-types", "--import", "./tests/register-typescript.mjs", "--test", "--test-reporter=tap", *tests, kind="node")
        elif name == "frontend-lint":
            # Component images do not contain the parent repository's .gitignore.
            # Preserve the existing lint rules and scan all first-party files.
            self.node("frontend", "npm", "run", "lint", "--",
                      "--ignore-pattern", "node_modules/",
                      "--ignore-pattern", "dist/",
                      "--ignore-pattern", "build/",
                      "--ignore-pattern", "coverage/")
        elif name in ("frontend-build", "backend-lint", "backend-build", "collector-typecheck", "collector-build"):
            component, action = name.split("-", 1)
            self.node(component, "npm", "run", action)
        elif name == "backend-unit":
            # The package script uses --passWithNoTests; deliberately fail empty discovery.
            self.node("backend", "./node_modules/.bin/vitest", "run", "--reporter=default", kind="vitest")
        elif name == "backend-e2e":
            self.e2e()
        elif name == "collector-tests":
            self.node("collector", "npm", "run", "test:cov", kind="vitest")
        elif name == "graph-engine":
            self.graph()
        elif name == "public-config":
            self.infra("python", "-c", "from pathlib import Path; from scripts.dev.configuration import load; load(Path('/public-template.env')); print('PASS: public configuration template schema')", config=True)
        elif name == "infra-static":
            self.static()
        elif name == "dev":
            self.unittest("scripts/dev")
        elif name == "legacy":
            files = sorted(p.stem for p in (self.source / "tests/dev").glob("test_*.py") if p.name != "test_windows_ca_trust.py")
            if not files:
                raise ExecutionError("No legacy Linux tests discovered")
            self.infra("python", "-m", "scripts.testing.unittest_report", "-v", *files, kind="unittest", pythonpath="/repo:/repo/tests/dev")
        elif name == "benchmarks":
            self.unittest("tests/benchmarks")
        elif name == "vault":
            self.unittest("infra/vault/scripts")
        elif name == "acl":
            self.ensure_image(PG)
            self.cmd(["bash", "tests/integration/test_incident_acl.sh"], timeout=300)
        elif name == "postgres-provisioning":
            image = self.build("postgres", self.source / "infra/docker/postgres")
            self.cmd(["python3", "infra/postgres/test_fresh_provisioning.py"], env={**self.env, "FT_TEST_POSTGRES_IMAGE": image}, timeout=300)
        elif name == "waf":
            self.ensure_image(WAF)
            self.cmd(["python3", "scripts/dev/verify_grafana_datasource.py", "--isolated"], timeout=300)
        elif name == "prometheus-config":
            self.prometheus("check", "config", "/etc/prometheus/prometheus.yml")
        elif name == "prometheus-rules":
            self.prometheus("test", "rules", "/etc/prometheus/tests/demo-lab.test.yml")
        elif name == "demo-python":
            self.unittest("demo-lab")
        elif name == "demo-node":
            self.infra("sh", "-ec", "bash -n demo-lab/demo.sh && node --check backend/scripts/demo-watch.mjs && node --check backend/scripts/demo-watch-format.mjs && exec node --test --test-reporter=tap backend/scripts/demo-watch-format.test.mjs", kind="node")
        else:
            raise ExecutionError(f"No adapter for {name}")

    def step(self, name, action, index, total):
        start = time.monotonic()
        self.log = self.report_dir / f"{name}.log"
        self.log.touch(mode=0o600, exist_ok=False)
        self.current_counts = None
        error = None
        try:
            if self.progress is None:
                print(f"[{index:02d}/{total:02d}] {name} ...", flush=True)
            else:
                self.progress.begin(index - 1)
            action()
        except (ExecutionError, ReportError, OSError, subprocess.SubprocessError) as exc:
            error = str(exc) if isinstance(exc, (ExecutionError, ReportError)) else type(exc).__name__
        except KeyboardInterrupt:
            error = "Interrupted"
            raise
        except Exception as exc:
            error = f"Unexpected runner error: {type(exc).__name__}"
        finally:
            elapsed = round(time.monotonic() - start, 3)
            result = {"name": name, "status": "FAIL" if error else "PASS", "seconds": elapsed,
                      "log": self.log.name, "counts": self.current_counts, "error": error}
            self.report["results"].append(result)
            if self.progress is not None and self.progress.active == index - 1:
                self.progress.finish_result(result)
                if error:
                    print(f"    {error}; see {self.log.name}", flush=True)
            else:
                extra = f"; {self.current_counts['passed']}/{self.current_counts['total']} tests passed" if self.current_counts else ""
                print(f"    {result['status']} ({elapsed:.1f}s{extra})" + (f" — {error}; see {self.log.name}" if error else ""), flush=True)
            self.save()
        return error is None

    def run(self):
        chosen = select(self.profile)
        live = self.profile in ("live", "full")
        planned = [s.name for s in chosen] + ([name for name, _ in LIVE] if live else [])
        total = len(planned)
        success = True
        interrupted = False
        self.save()
        try:
            if chosen:
                self.log.touch(mode=0o600)
                print("Preparing private snapshot of the current working tree ...", flush=True)
                self.report["provenance"] = copy_snapshot(self.root, self.source, self.template_config)
                self.report["test_files"] = test_inventory(self.source)
                self.docker.preflight()
                self.ready = True
                self.save()
                self.progress = SuiteProgress(planned, self.profile)
                for i, suite in enumerate(chosen, 1):
                    if not self.step(suite.name, lambda s=suite: self.dispatch(s.name), i, total):
                        success = False
            if live:
                print("LIVE: checks the deployed runtime; source/image revision equivalence is NOT verified.", flush=True)
                if success:
                    if self.progress is None:
                        self.progress = SuiteProgress(planned, self.profile)
                    for i, (name, flag) in enumerate(LIVE, len(chosen) + 1):
                        # Explicit operator-selected runtime checks use the real checkout and its existing guarded environment.
                        if not self.step(name, lambda flag=flag: self.cmd(["bash", "scripts/bootstrap.sh", flag], cwd=self.root, env=os.environ.copy(), timeout=300), i, total):
                            success = False
                else:
                    for name, _ in LIVE:
                        self.report["results"].append({"name": name, "status": "NOT RUN", "error": "Source regression failed"})
        except KeyboardInterrupt:
            interrupted = True
            success = False
        except (SnapshotError, ExecutionError, OSError, subprocess.SubprocessError) as exc:
            success = False
            self.report["preflight_error"] = str(exc) if isinstance(exc, (SnapshotError, ExecutionError)) else type(exc).__name__
            print(f"ERROR: {self.report['preflight_error']}", flush=True)
        except Exception as exc:
            success = False
            self.report["preflight_error"] = f"Unexpected runner error: {type(exc).__name__}"
            print(f"ERROR: {self.report['preflight_error']}", flush=True)
        finally:
            if self.progress is not None:
                self.progress.close()
            if self.ready:
                print("[+] Cleaning run-owned resources ...", flush=True)
                self.report["cleanup_errors"] = self.docker.cleanup()
            done = {r["name"] for r in self.report["results"]}
            for name in planned:
                if name not in done:
                    self.report["results"].append({"name": name, "status": "NOT RUN", "error": "Preflight failure or interruption"})
            for i, result in enumerate(self.report["results"], 1):
                if result["status"] == "NOT RUN":
                    print(f" => [{i:02d}/{total:02d}] {result['name']} NOT RUN", flush=True)
            success = success and not self.report["cleanup_errors"] and all(r["status"] == "PASS" for r in self.report["results"])
            self.report["status"] = "interrupted" if interrupted else "passed" if success else "failed"
            sums = {k: sum(r["counts"][k] for r in self.report["results"] if r.get("counts")) for k in ("total", "passed", "failed", "skipped")}
            self.report["counted_tests"] = sums
            self.report["suites_with_counts"] = sum(r.get("counts") is not None for r in self.report["results"])
            self.report["finished_at"] = datetime.now(timezone.utc).isoformat()
            self.save()
            passed_suites = sum(r["status"] == "PASS" for r in self.report["results"])
            suffix = (f"; {sums['passed']}/{sums['total']} counted tests passed"
                      if self.report["suites_with_counts"] else "")
            print(f"\nRESULT: {self.report['status'].upper()} — {passed_suites}/{len(planned)} suites{suffix}", flush=True)
            if not self.report["suites_with_counts"]:
                print("Individual test counts: not available for this run", flush=True)
            for exclusion in self.report["platform_exclusions"]:
                print(f"EXCLUDED: {exclusion}")
            for error in self.report["cleanup_errors"]:
                print(f"CLEANUP ERROR: {error}")
            print(f"Report: {self.report_dir / 'report.json'}")
        return 130 if interrupted else 0 if success else 1


def report_directory(root, profile="all", *, started_at=None):
    if profile not in PROFILES:
        raise ExecutionError("Unknown report profile")
    started_at = started_at if started_at is not None else datetime.now(timezone.utc)
    timestamp = started_at.astimezone(timezone.utc).strftime("%Y-%m-%d_%H-%M-%S_UTC")
    base = root / ".test-results"
    base.mkdir(mode=0o700, exist_ok=True)
    info = base.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ExecutionError(".test-results must be a private, owned directory (mode 0700, no symlink)")
    return Path(tempfile.mkdtemp(prefix=f"run-{timestamp}-{profile}-", dir=base))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profile", choices=PROFILES, nargs="?", default="all")
    parser.add_argument("--plan", action="store_true", help="Print selected suites without preparing or running anything")
    args = parser.parse_args(argv)
    if args.plan:
        for suite in select(args.profile):
            print(f"{suite.name:24} {suite.description}")
        if args.profile in ("live", "full"):
            for name, _ in LIVE:
                print(f"{name:24} Existing runtime only; no source revision assertion")
        if args.profile in ("all", "full", "infra"):
            print("EXCLUDED: " + PLATFORM_EXCLUSION)
        return 0
    try:
        if os.name != "posix" or not Path("/proc/sys/kernel/osrelease").is_file() or "microsoft" in Path("/proc/sys/kernel/osrelease").read_text().lower() or os.getuid() == 0:
            raise ExecutionError("Native Linux, non-root operator required")
        # Python 3.11+ for hashlib.file_digest; runtime image uses 3.12.
        if sys.version_info < (3, 11):
            raise ExecutionError("Python 3.11+ required")
        started_at = datetime.now(timezone.utc)
        report = report_directory(ROOT, args.profile, started_at=started_at)
        def terminate(_signal, _frame):
            raise KeyboardInterrupt
        previous = signal.signal(signal.SIGTERM, terminate)
        try:
            with tempfile.TemporaryDirectory(prefix="ft-test-") as directory:
                return Runner(ROOT, args.profile, report, Path(directory), uuid.uuid4().hex,
                              started_at=started_at).run()
        finally:
            signal.signal(signal.SIGTERM, previous)
    except (ExecutionError, OSError) as exc:
        print(f"ERROR: {exc}" if isinstance(exc, ExecutionError) else "ERROR: Cannot prepare runner workspace")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
