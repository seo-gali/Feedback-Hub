ALTER TABLE projects
  ADD COLUMN description TEXT NOT NULL DEFAULT '',
  ADD COLUMN project_type TEXT NOT NULL DEFAULT 'web' CHECK (project_type IN ('web','desktop','cli','ai')),
  ADD COLUMN technology_stack JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(technology_stack) = 'array'),
  ADD COLUMN repository_url TEXT,
  ADD COLUMN workspaces JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(workspaces) = 'array'),
  ADD COLUMN ai_tools JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(ai_tools) = 'array'),
  ADD COLUMN profile_version INTEGER NOT NULL DEFAULT 1 CHECK (profile_version > 0);

ALTER TABLE feedback ADD COLUMN source TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web','native'));

CREATE TABLE development_sessions (
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  reporter_id UUID NOT NULL REFERENCES users(id),
  tool TEXT NOT NULL,
  session_id TEXT NOT NULL,
  model TEXT,
  working_directory TEXT NOT NULL,
  activity_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (project_id, reporter_id, tool, session_id)
);

CREATE INDEX development_sessions_recent_idx ON development_sessions(project_id, activity_at DESC);

CREATE FUNCTION register_project(actor_id UUID, project_slug TEXT, profile JSONB) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE new_id UUID;
BEGIN
  PERFORM 1 FROM public.project_members WHERE user_id=actor_id AND role='admin' LIMIT 1 FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='FH403', MESSAGE='Project admin required'; END IF;

  INSERT INTO public.projects(project_key,name,description,project_type,technology_stack,repository_url,workspaces,ai_tools)
  VALUES(project_slug,profile->>'name',profile->>'description',profile->>'project_type',profile->'technology_stack',
    profile->>'repository_url',profile->'workspaces',profile->'ai_tools')
  ON CONFLICT(project_key) DO NOTHING RETURNING id INTO new_id;
  IF new_id IS NOT NULL THEN
    INSERT INTO public.project_members(project_id,user_id,role) VALUES(new_id,actor_id,'admin');
  END IF;
  RETURN new_id;
END;
$$;

REVOKE ALL ON FUNCTION register_project(UUID,TEXT,JSONB) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='feedback_hub_runtime') THEN
    GRANT EXECUTE ON FUNCTION register_project(UUID,TEXT,JSONB) TO feedback_hub_runtime;
    GRANT UPDATE (name,description,project_type,technology_stack,repository_url,workspaces,ai_tools,profile_version)
      ON projects TO feedback_hub_runtime;
    GRANT SELECT, INSERT ON development_sessions TO feedback_hub_runtime;
    GRANT UPDATE (model,working_directory,activity_at) ON development_sessions TO feedback_hub_runtime;
  END IF;
END;
$$;
