#!/usr/bin/env bash
set -Eeuo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."

RUN_ID="${FT_TEST_RUN_ID:-$(python3 -c 'import uuid; print(uuid.uuid4().hex)')}"
[[ "$RUN_ID" =~ ^[a-f0-9]{32}$ ]] || { echo "ERROR: Invalid test run ID" >&2; exit 1; }
NAME="ft-pr133-acl-regression-${RUN_ID}-$$"
IMAGE="${FT_TEST_POSTGRES_IMAGE:-postgres:18-bookworm}"

if docker container inspect "$NAME" >/dev/null 2>&1; then
  echo "ERROR: Test container already exists" >&2
  exit 1
fi

cleanup() {
  local identity id owner
  identity="$(docker container inspect --format '{{.Id}} {{ index .Config.Labels "ft.testing.run" }}' "$NAME" 2>/dev/null)" || return 0
  read -r id owner <<< "$identity"
  if [[ ! "$id" =~ ^[a-f0-9]{64}$ || "$owner" != "$RUN_ID" ]]; then
    echo "ERROR: Refusing cleanup of unowned ACL test container" >&2
    return 1
  fi
  docker container rm -f -v "$id" >/dev/null
}
trap cleanup EXIT

AUDIT_SQL="$(python3 - <<'PY'
import ast
from pathlib import Path

tree = ast.parse(Path("scripts/dev/bootstrap_migrations.py").read_text())
items = [
    ast.literal_eval(node.value)
    for node in tree.body
    if isinstance(node, ast.Assign)
    and any(isinstance(t, ast.Name) and t.id == "GRANTS_SQL"
            for t in node.targets)
]
assert len(items) == 1
print(items[0])
PY
)"

docker run -d --rm \
  --name "$NAME" \
  --label "ft.testing.run=$RUN_ID" \
  --network none \
  --tmpfs /var/lib/postgresql:rw,mode=1777 \
  -e POSTGRES_PASSWORD=throwaway_test_only \
  "$IMAGE" >/dev/null

ready=false
for i in {1..30}; do
  if docker exec "$NAME" pg_isready -U postgres -d postgres \
    >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 1
done
[[ "$ready" == true ]] || { echo "PostgreSQL unavailable"; exit 1; }

psql_test() {
  docker exec -i "$NAME" psql -X -qAt \
    -v ON_ERROR_STOP=1 -U postgres -d postgres
}

sql() {
  docker exec "$NAME" psql -X -q \
    -v ON_ERROR_STOP=1 -U postgres -d postgres \
    -c "$1" >/dev/null
}

apply_grants() {
  psql_test < infra/postgres/reconcile-grants.sql >/dev/null
}

check_audit() {
  local expected="$1"
  local actual
  actual="$(printf '%s\n' "$AUDIT_SQL" | psql_test)"

  if [[ "$actual" != "$expected" ]]; then
    echo "FAIL: expected=$expected actual=$actual"
    exit 1
  fi
  echo "PASS: audit=$expected"
}

echo "=== Prepare schema ==="

psql_test <<'SQL' >/dev/null
CREATE ROLE transcendence_migrator NOLOGIN;
CREATE ROLE transcendence_app NOLOGIN;
GRANT USAGE, CREATE ON SCHEMA public TO transcendence_migrator;

SET ROLE transcendence_migrator;
CREATE TABLE public.users (id UUID PRIMARY KEY, "passwordHash" TEXT NOT NULL DEFAULT 'test-only');
CREATE TABLE public.sessions (id UUID PRIMARY KEY);
CREATE TABLE public._prisma_migrations (id TEXT PRIMARY KEY);
RESET ROLE;
SQL

{
  echo 'SET ROLE transcendence_migrator;'
  cat backend/prisma/migrations/20261112140000_add_incidents/migration.sql
  cat backend/prisma/migrations/20261120161500_add_friendships/migration.sql
  cat backend/prisma/migrations/20261120173500_add_user_avatars/migration.sql
  cat backend/prisma/migrations/20261129110000_add_direct_messages/migration.sql
  cat backend/prisma/migrations/20261201150000_add_oauth_identities/migration.sql
  cat backend/prisma/migrations/20261202120000_add_two_factor_auth/migration.sql
  echo 'RESET ROLE;'
} | psql_test >/dev/null

echo "=== Verify grants ==="
apply_grants
check_audit ready

echo "=== Verify missing and excessive privileges ==="

for change in \
  'REVOKE INSERT ON public.incident_events FROM transcendence_app' \
  'REVOKE USAGE ON SEQUENCE public.incident_events_seq_seq FROM transcendence_app' \
  'GRANT DELETE ON public.incidents TO transcendence_app' \
  'GRANT UPDATE ON public.incident_events TO transcendence_app' \
  'GRANT UPDATE ON SEQUENCE public.incident_events_seq_seq TO transcendence_app' \
  'REVOKE SELECT ON public.friendships FROM transcendence_app' \
  'REVOKE DELETE ON public.friendships FROM transcendence_app' \
  'GRANT TRUNCATE ON public.friendships TO transcendence_app' \
  'REVOKE SELECT ON public.user_avatars FROM transcendence_app' \
  'REVOKE UPDATE ON public.user_avatars FROM transcendence_app' \
  'GRANT TRUNCATE ON public.user_avatars TO transcendence_app' \
  'REVOKE SELECT ON public.direct_messages FROM transcendence_app' \
  'REVOKE INSERT ON public.direct_messages FROM transcendence_app' \
  'GRANT UPDATE ON public.direct_messages TO transcendence_app' \
  'GRANT DELETE ON public.direct_messages TO transcendence_app' \
  'GRANT TRUNCATE ON public.direct_messages TO transcendence_app' \
  'GRANT MAINTAIN ON public.direct_messages TO transcendence_app' \
  'REVOKE SELECT ON public.oauth_identities FROM transcendence_app' \
  'REVOKE INSERT ON public.oauth_identities FROM transcendence_app' \
  'REVOKE DELETE ON public.oauth_identities FROM transcendence_app' \
  'GRANT UPDATE ON public.oauth_identities TO transcendence_app' \
  'GRANT TRUNCATE ON public.oauth_identities TO transcendence_app' \
  'GRANT MAINTAIN ON public.oauth_identities TO transcendence_app' \
  'REVOKE SELECT ON public.two_factor_credentials FROM transcendence_app' \
  'REVOKE INSERT ON public.two_factor_credentials FROM transcendence_app' \
  'REVOKE UPDATE ON public.two_factor_credentials FROM transcendence_app' \
  'REVOKE DELETE ON public.two_factor_credentials FROM transcendence_app' \
  'GRANT TRUNCATE ON public.two_factor_credentials TO transcendence_app' \
  'GRANT REFERENCES ON public.two_factor_credentials TO transcendence_app' \
  'GRANT TRIGGER ON public.two_factor_credentials TO transcendence_app' \
  'GRANT MAINTAIN ON public.two_factor_credentials TO transcendence_app' \
  'REVOKE SELECT ON public.two_factor_recovery_codes FROM transcendence_app' \
  'REVOKE INSERT ON public.two_factor_recovery_codes FROM transcendence_app' \
  'GRANT UPDATE ON public.two_factor_recovery_codes TO transcendence_app' \
  'REVOKE DELETE ON public.two_factor_recovery_codes FROM transcendence_app' \
  'GRANT TRUNCATE ON public.two_factor_recovery_codes TO transcendence_app' \
  'GRANT REFERENCES ON public.two_factor_recovery_codes TO transcendence_app' \
  'GRANT TRIGGER ON public.two_factor_recovery_codes TO transcendence_app' \
  'GRANT MAINTAIN ON public.two_factor_recovery_codes TO transcendence_app'
do
  sql "$change"
  check_audit pending
  apply_grants
  check_audit ready
done

echo "=== Verify direct message constraints and runtime permissions ==="

psql_test <<'SQL' >/dev/null
SET ROLE transcendence_app;
INSERT INTO public.users (id) VALUES
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002');
INSERT INTO public.direct_messages ("id", "senderId", "recipientId", "clientMessageId", "content") VALUES
  ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001',
   '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000004', 'hello');

DO $acl_test$
BEGIN
    IF (SELECT count(*) FROM public.direct_messages) <> 1 THEN
        RAISE EXCEPTION 'Message not readable';
    END IF;
    BEGIN
        UPDATE public.direct_messages SET content = 'changed';
        RAISE EXCEPTION 'Unexpected UPDATE privilege';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        DELETE FROM public.direct_messages;
        RAISE EXCEPTION 'Unexpected DELETE privilege';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        DELETE FROM public.users WHERE id = '00000000-0000-4000-8000-000000000001';
        RAISE EXCEPTION 'Unexpected account cascade';
    EXCEPTION WHEN restrict_violation OR foreign_key_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO public.direct_messages ("id", "senderId", "recipientId", "clientMessageId", "content") VALUES
          ('00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001',
           '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000006', 'hello');
        RAISE EXCEPTION 'Unexpected self-message';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO public.direct_messages ("id", "senderId", "recipientId", "clientMessageId", "content") VALUES
          ('00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001',
           '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000006', U&'\00A0');
        RAISE EXCEPTION 'Unexpected blank message';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO public.direct_messages ("id", "senderId", "recipientId", "clientMessageId", "content") VALUES
          ('00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001',
           '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000004', 'retry');
        RAISE EXCEPTION 'Unexpected duplicate idempotency key';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
END
$acl_test$;
RESET ROLE;
SQL

echo "=== Verify OAuth identity constraints and grants ==="
psql_test <<'SQL' >/dev/null
SET ROLE transcendence_app;
INSERT INTO public.oauth_identities ("id", "userId", "provider", "providerUserId") VALUES
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000001', 'github', '123');
DO $oauth_acl$
BEGIN
    IF (SELECT count(*) FROM public.oauth_identities) <> 1 THEN
        RAISE EXCEPTION 'OAuth identity not readable';
    END IF;
    BEGIN
        UPDATE public.oauth_identities SET "providerUserId" = '999';
        RAISE EXCEPTION 'Unexpected OAuth identity UPDATE privilege';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO public.oauth_identities ("id", "userId", "provider", "providerUserId") VALUES
          ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000002', 'github', '123');
        RAISE EXCEPTION 'Unexpected duplicate provider identity';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO public.oauth_identities ("id", "userId", "provider", "providerUserId") VALUES
          ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000001', 'github', '456');
        RAISE EXCEPTION 'Unexpected duplicate user provider';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    DELETE FROM public.oauth_identities;
END
$oauth_acl$;
RESET ROLE;
SQL

echo "=== Verify 2FA constraints and runtime permissions ==="
psql_test <<'SQL' >/dev/null
SET ROLE transcendence_app;
INSERT INTO public.two_factor_credentials ("id", "userId", "encryptedSecret", "lastUsedStep") VALUES
  ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000001', 'synthetic-envelope', 1);
INSERT INTO public.two_factor_recovery_codes ("selector", "credentialId", "codeHash") VALUES
  ('0123456789abcdef', '00000000-0000-4000-8000-000000000021', 'synthetic-verifier');
DO $two_factor_acl$
BEGIN
    BEGIN
        INSERT INTO public.two_factor_credentials ("id", "userId", "encryptedSecret", "lastUsedStep") VALUES
          ('00000000-0000-4000-8000-000000000022', '00000000-0000-4000-8000-000000000001', 'synthetic-envelope', 1);
        RAISE EXCEPTION 'Unexpected duplicate 2FA credential';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    BEGIN
        UPDATE public.two_factor_credentials SET "lastUsedStep" = -1;
        RAISE EXCEPTION 'Unexpected negative TOTP counter';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        UPDATE public.two_factor_recovery_codes SET "codeHash" = 'changed';
        RAISE EXCEPTION 'Unexpected recovery verifier UPDATE privilege';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    UPDATE public.two_factor_credentials SET "lastUsedStep" = 2 WHERE "lastUsedStep" < 2;
    IF NOT FOUND THEN RAISE EXCEPTION 'TOTP counter update failed'; END IF;
    UPDATE public.two_factor_credentials SET "lastUsedStep" = 2 WHERE "lastUsedStep" < 2;
    IF FOUND THEN RAISE EXCEPTION 'TOTP counter replay accepted'; END IF;
    DELETE FROM public.two_factor_credentials WHERE id = '00000000-0000-4000-8000-000000000021';
    IF EXISTS (SELECT 1 FROM public.two_factor_recovery_codes WHERE "selector" = '0123456789abcdef') THEN
        RAISE EXCEPTION 'Recovery code survived credential removal';
    END IF;
END
$two_factor_acl$;
RESET ROLE;
SQL

echo "=== Verify ownership ==="
sql 'ALTER TABLE public.two_factor_credentials OWNER TO postgres'
check_audit pending
sql 'ALTER TABLE public.two_factor_credentials OWNER TO transcendence_migrator'
check_audit ready

sql 'ALTER TABLE public.two_factor_recovery_codes OWNER TO postgres'
check_audit pending
sql 'ALTER TABLE public.two_factor_recovery_codes OWNER TO transcendence_migrator'
check_audit ready

sql 'ALTER TABLE public.oauth_identities OWNER TO postgres'
check_audit pending
sql 'ALTER TABLE public.oauth_identities OWNER TO transcendence_migrator'
check_audit ready

sql 'ALTER TABLE public.direct_messages OWNER TO postgres'
check_audit pending
sql 'ALTER TABLE public.direct_messages OWNER TO transcendence_migrator'
check_audit ready

sql 'ALTER TABLE public.incident_events OWNER TO postgres'
check_audit pending

sql 'ALTER TABLE public.incident_events OWNER TO transcendence_migrator'
check_audit ready

echo "=== Verify idempotence ==="
apply_grants
check_audit ready

echo "PASS: Incident ACL integration regression"
