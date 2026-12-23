CREATE INDEX feedback_project_kind_created_idx ON public.feedback(project_id, kind, created_at DESC);
CREATE INDEX project_members_user_idx ON public.project_members(user_id, project_id);

CREATE FUNCTION public.add_project_member(actor UUID, target UUID, login TEXT, label TEXT, credential TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE member_id UUID;
BEGIN
  PERFORM 1 FROM public.project_members
    WHERE project_id=target AND user_id=actor AND role='admin' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='FH403', MESSAGE='Project admin required'; END IF;

  IF credential IS NULL THEN
    SELECT user_id INTO member_id FROM public.local_credentials
      WHERE login_name=login AND disabled_at IS NULL FOR SHARE;
    IF NOT FOUND THEN RETURN FALSE; END IF;
  ELSE
    IF credential NOT LIKE '$argon2id$%' OR label IS NULL THEN RETURN FALSE; END IF;
    INSERT INTO public.users(external_subject,display_name)
      VALUES('local:' || gen_random_uuid()::text,label) RETURNING id INTO member_id;
    INSERT INTO public.local_credentials(user_id,login_name,password_hash) VALUES(member_id,login,credential);
  END IF;
  INSERT INTO public.project_members(project_id,user_id,role) VALUES(target,member_id,'member')
    ON CONFLICT DO NOTHING;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.add_project_member(UUID,UUID,TEXT,TEXT,TEXT) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='feedback_hub_runtime') THEN
    IF has_table_privilege('feedback_hub_runtime','public.project_members','SELECT')
       AND has_function_privilege('feedback_hub_runtime','public.register_project(uuid,text,jsonb)','EXECUTE') THEN
      GRANT EXECUTE ON FUNCTION public.add_project_member(UUID,UUID,TEXT,TEXT,TEXT) TO feedback_hub_runtime;
    END IF;
  END IF;
END;
$$;
