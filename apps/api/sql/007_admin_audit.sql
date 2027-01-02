CREATE TABLE public.admin_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  actor_id UUID,
  database_user TEXT NOT NULL,
  table_name TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('INSERT','UPDATE','DELETE')),
  target JSONB NOT NULL,
  changed_fields TEXT[] NOT NULL
);

CREATE INDEX admin_audit_log_recent_idx ON public.admin_audit_log(occurred_at DESC);
REVOKE ALL ON public.admin_audit_log FROM PUBLIC;

CREATE FUNCTION public.record_admin_change() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  previous JSONB := CASE WHEN TG_OP='INSERT' THEN '{}'::jsonb ELSE to_jsonb(OLD) END;
  current JSONB := CASE WHEN TG_OP='DELETE' THEN '{}'::jsonb ELSE to_jsonb(NEW) END;
  subject JSONB := CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  fields TEXT[];
BEGIN
  IF TG_OP='UPDATE' THEN
    SELECT array_agg(key ORDER BY key) INTO fields FROM jsonb_object_keys(current) AS key
      WHERE current->key IS DISTINCT FROM previous->key;
    IF fields IS NULL THEN RETURN NULL; END IF;
  END IF;
  INSERT INTO public.admin_audit_log(actor_id,database_user,table_name,operation,target,changed_fields)
  VALUES(NULLIF(current_setting('feedback_hub.actor_id',true),'')::uuid,session_user,TG_TABLE_NAME,TG_OP,
    (SELECT COALESCE(jsonb_object_agg(key,value),'{}'::jsonb) FROM jsonb_each(subject)
      WHERE key IN ('id','project_id','user_id','project_key','login_name','role','provider_key')),
    COALESCE(fields,'{}'));
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.record_admin_change() FROM PUBLIC;

CREATE TRIGGER projects_audit AFTER INSERT OR UPDATE OR DELETE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.record_admin_change();
CREATE TRIGGER project_members_audit AFTER INSERT OR UPDATE OR DELETE ON public.project_members
  FOR EACH ROW EXECUTE FUNCTION public.record_admin_change();
CREATE TRIGGER project_integrations_audit AFTER INSERT OR UPDATE OR DELETE ON public.project_integrations
  FOR EACH ROW EXECUTE FUNCTION public.record_admin_change();
CREATE TRIGGER local_credentials_audit AFTER INSERT OR UPDATE OR DELETE ON public.local_credentials
  FOR EACH ROW EXECUTE FUNCTION public.record_admin_change();
