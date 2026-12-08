"""Exercise the real static shell adapter with synthetic files and no Docker."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock

from scripts.testing.runner import Runner


VAULT_SOURCES = (
    "infra/vault/scripts/rotate-approle.py",
    "infra/vault/scripts/test_rotate_approle.py",
    "infra/vault/cleanroom/preflight.py",
    "infra/vault/scripts/check-readiness.py",
    "infra/vault/scripts/test_check_readiness.py",
    "infra/vault/scripts/dev-unseal.py",
    "infra/vault/scripts/dev_unseal_workflow.py",
)
DEFAULT_CONFIG = "compose -f compose.yml config --quiet"
ALL_CONFIG = 'compose --profile * -f compose.yml config --quiet'
SERVICES = "compose -f compose.yml config --services"
SERVER = "compose --env-file /dev/null --profile * -f infra/vault/server/compose.yml config --quiet"


class LegacyCIParityTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.trace = self.root / "trace.txt"
        for path in (*VAULT_SOURCES, "infra/postgres/provision.py"):
            self.write(path, "value = 1\n")
        for path in ("scripts/bootstrap.sh", "scripts/install-deps.sh",
                     "infra/vault/scripts/helper.sh", "infra/vault/server/helper.sh"):
            self.write(path, "#!/bin/sh\nexit 0\n")
        self.write("infra/monitoring/grafana/dashboards/example.json", "{}\n")
        self.write("scripts/dev/configuration.py", '''import os
import sys
with open(os.environ["TRACE"], "a") as trace:
    trace.write(" ".join(sys.argv[1:]) + "\\n")
if "--services" in sys.argv:
    print("graph-engine")
    if os.environ["FAIL_MODE"] == "services":
        raise SystemExit(7)
if sys.argv[1:] == ["compose", "-f", "compose.yml", "config", "--quiet"]:
    if os.environ["FAIL_MODE"] == "default":
        raise SystemExit(8)
''')
        docker = self.write("bin/docker", '#!/bin/sh\nprintf "%s\\n" "$*" >> "$TRACE"\n')
        docker.chmod(0o700)
        (self.root / "bin/python").symlink_to(sys.executable)
        infra = Mock()
        Runner.static(SimpleNamespace(infra=infra))
        infra.assert_called_once()
        self.command = infra.call_args.args

    def write(self, name, content):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
        return path

    def run_static(self, failure=""):
        self.trace.write_text("", encoding="utf-8")
        env = {"PATH": str(self.root / "bin") + os.pathsep + os.defpath,
               "TRACE": str(self.trace), "FAIL_MODE": failure,
               "PYTHONDONTWRITEBYTECODE": "1"}
        return subprocess.run(self.command, cwd=self.root, env=env,
                              capture_output=True, text=True, timeout=15)

    def test_static_preserves_default_and_all_profile_compose_checks(self):
        result = self.run_static()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.trace.read_text().splitlines(),
                         [DEFAULT_CONFIG, ALL_CONFIG, SERVICES, SERVER])
        self.assertFalse(list(self.root.rglob("*.pyc")))

    def test_each_legacy_vault_source_must_compile(self):
        for source in VAULT_SOURCES:
            with self.subTest(source=source):
                # ast.parse accepts a module-level return; compile rejects it.
                path = self.write(source, "return\n")
                try:
                    result = self.run_static()
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn("SyntaxError", result.stderr)
                    self.assertIn(source, result.stderr)
                    self.assertEqual(self.trace.read_text(), "")
                finally:
                    path.write_text("value = 1\n", encoding="utf-8")

    def test_default_compose_validation_failure_is_fatal(self):
        result = self.run_static("default")
        self.assertEqual(result.returncode, 8, result.stderr)
        self.assertEqual(self.trace.read_text().splitlines(), [DEFAULT_CONFIG])

    def test_services_pipeline_cannot_hide_compose_failure(self):
        result = self.run_static("services")
        self.assertEqual(result.returncode, 7, result.stderr)
        self.assertEqual(self.trace.read_text().splitlines(),
                         [DEFAULT_CONFIG, ALL_CONFIG, SERVICES])
