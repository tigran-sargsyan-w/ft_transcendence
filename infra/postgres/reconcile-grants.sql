\set ON_ERROR_STOP on

BEGIN;

-- Required roles and tables must already exist.
-- Run this script after Prisma migrations.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'transcendence_app'
    ) THEN
        RAISE EXCEPTION 'Missing role: transcendence_app';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'transcendence_migrator'
    ) THEN
        RAISE EXCEPTION 'Missing role: transcendence_migrator';
    END IF;

    IF to_regclass('public.users') IS NULL
       OR to_regclass('public.sessions') IS NULL
       OR to_regclass('public._prisma_migrations') IS NULL
       OR to_regclass('public.incidents') IS NULL
       OR to_regclass('public.incident_events') IS NULL
       OR to_regclass('public.friendships') IS NULL
       OR to_regclass('public.user_avatars') IS NULL
       OR to_regclass('public.direct_messages') IS NULL
       OR to_regclass('public.oauth_identities') IS NULL
       OR to_regclass('public.two_factor_credentials') IS NULL
       OR to_regclass('public.two_factor_recovery_codes') IS NULL
       OR to_regclass('public.incident_events_seq_seq') IS NULL
    THEN
        RAISE EXCEPTION 'Required Prisma tables are missing';
    END IF;
END
$$;

-- Backend: schema access, but no object creation.
GRANT USAGE ON SCHEMA public
TO transcendence_app;

REVOKE CREATE ON SCHEMA public
FROM transcendence_app;

-- Migrator: permission to create and modify schema objects.
GRANT USAGE, CREATE ON SCHEMA public
TO transcendence_migrator;

-- Remove previous direct table grants before applying the allowlist.
REVOKE ALL PRIVILEGES
ON TABLE
    public.users,
    public.sessions,
    public._prisma_migrations,
    public.incidents,
    public.incident_events,
    public.friendships,
    public.user_avatars,
    public.direct_messages,
    public.oauth_identities,
    public.two_factor_credentials,
    public.two_factor_recovery_codes
FROM transcendence_app;

-- Remove previous sequence privileges before applying the allowlist.
REVOKE ALL PRIVILEGES
ON SEQUENCE public.incident_events_seq_seq
FROM transcendence_app;

-- Backend: application data access only.
GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.users, public.sessions
TO transcendence_app;

-- Backend: read-only Prisma migration status.
GRANT SELECT
ON TABLE public._prisma_migrations
TO transcendence_app;

-- Incident API: read, create and update incidents.
GRANT SELECT, INSERT, UPDATE
ON TABLE public.incidents
TO transcendence_app;

-- Incident timeline: append-only events.
GRANT SELECT, INSERT
ON TABLE public.incident_events
TO transcendence_app;

-- Friends API: a user can create, accept and delete friendships.
-- Row ownership is enforced by the NestJS service, not by RLS in v1.
GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.friendships
TO transcendence_app;

-- Avatar API: only the application owns and updates the image rows.
GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.user_avatars
TO transcendence_app;

-- Direct messages are append-only; neither friendship removal nor the runtime
-- role can delete or edit existing messages.
GRANT SELECT, INSERT
ON TABLE public.direct_messages
TO transcendence_app;

-- External identity links are immutable; create, read or unlink.
GRANT SELECT, INSERT, DELETE
ON TABLE public.oauth_identities
TO transcendence_app;

-- The credential's consumed time step is advanced atomically. Recovery code
-- verifiers are immutable: issuance inserts rows, consumption deletes rows.
GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.two_factor_credentials
TO transcendence_app;

GRANT SELECT, INSERT, DELETE
ON TABLE public.two_factor_recovery_codes
TO transcendence_app;

-- Required for the SERIAL event sequence.
GRANT USAGE
ON SEQUENCE public.incident_events_seq_seq
TO transcendence_app;

COMMIT;
