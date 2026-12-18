BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname IN ('feedback_hub_runtime','feedback_hub_app')) THEN
    RAISE EXCEPTION 'Existing roles must be reviewed before provisioning';
  END IF;
END $$;

CREATE ROLE feedback_hub_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE feedback_hub_app LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT feedback_hub_runtime TO feedback_hub_app;

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO feedback_hub_runtime', current_database());
END $$;

GRANT USAGE ON SCHEMA public TO feedback_hub_runtime;
GRANT SELECT ON public.projects, public.project_integrations, public.project_members, public.local_credentials TO feedback_hub_runtime;
GRANT SELECT, INSERT, UPDATE ON public.users, public.user_identities, public.admin_sessions,
  public.feedback, public.feedback_snapshots, public.feedback_assets, public.feedback_comments,
  public.feedback_mentions, public.feedback_events, public.notifications, public.feedback_evidence
  TO feedback_hub_runtime;

COMMIT;
