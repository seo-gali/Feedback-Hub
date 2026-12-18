-- 피드백 플랫폼 초기 스키마
CREATE TABLE projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_subject TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE project_members (
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('member','admin')),
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  requester_id UUID NOT NULL REFERENCES users(id),
  assignee_id UUID REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('bug','improvement','ai','other')),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received','review','progress','done','hold')),
  page_path TEXT,
  screen_id TEXT,
  app_version TEXT,
  environment JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX feedback_project_created_idx ON feedback(project_id, created_at DESC);
CREATE INDEX feedback_assignee_idx ON feedback(assignee_id, created_at DESC);

CREATE TABLE feedback_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  feedback_id UUID NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
  screenshot_object_key TEXT,
  dom_object_key TEXT,
  target_selector TEXT,
  target_rect JSONB,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (screenshot_object_key IS NOT NULL OR dom_object_key IS NOT NULL)
);

CREATE TABLE feedback_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  feedback_id UUID NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES users(id),
  content TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','internal')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX feedback_comments_feed_idx ON feedback_comments(feedback_id, created_at);

CREATE TABLE feedback_mentions (
  comment_id UUID NOT NULL REFERENCES feedback_comments(id) ON DELETE CASCADE,
  mentioned_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (comment_id, mentioned_user_id)
);

CREATE TABLE feedback_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  feedback_id UUID NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES users(id),
  event_type TEXT NOT NULL CHECK (event_type IN ('created','assigned','status_changed')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX feedback_events_feed_idx ON feedback_events(feedback_id, created_at);

CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES users(id),
  feedback_id UUID NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
  comment_id UUID REFERENCES feedback_comments(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('mention','comment','reply','assigned')),
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- 댓글 1개에 수신자별 알림을 최대 1개 생성
CREATE UNIQUE INDEX notifications_comment_recipient_unique
  ON notifications(recipient_id, comment_id) WHERE comment_id IS NOT NULL;
CREATE INDEX notifications_user_created_idx ON notifications(recipient_id, created_at DESC);
