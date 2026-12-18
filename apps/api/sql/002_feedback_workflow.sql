-- 재요청 및 개발 인수인계 데이터 확장
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_status_check;
ALTER TABLE feedback ADD CONSTRAINT feedback_status_check
  CHECK (status IN ('received', 'review', 'progress', 'done', 'hold', 're_requested'));

ALTER TABLE feedback_events DROP CONSTRAINT IF EXISTS feedback_events_event_type_check;
ALTER TABLE feedback_events ADD CONSTRAINT feedback_events_event_type_check
  CHECK (event_type IN ('created', 'assigned', 'status_changed', 're_requested', 'exported', 'evidence_added'));

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('mention', 'comment', 'reply', 'assigned', 're_requested'));

-- 비공개 첨부와 수정 전후 이미지 메타데이터
CREATE TABLE feedback_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  feedback_id UUID NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
  comment_id UUID REFERENCES feedback_comments(id) ON DELETE SET NULL,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  object_key TEXT NOT NULL UNIQUE,
  original_filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  kind TEXT NOT NULL CHECK (kind IN ('attachment', 'comment_attachment', 'before', 'after')),
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'internal')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX feedback_assets_feedback_idx ON feedback_assets(feedback_id, created_at);

-- 외부 프로젝트 수정 결과에 대한 수동 기록 (외부 코드 접근 없음)
CREATE TABLE feedback_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  feedback_id UUID NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES users(id),
  before_asset_id UUID REFERENCES feedback_assets(id),
  after_asset_id UUID REFERENCES feedback_assets(id),
  commit_hash TEXT,
  commit_message TEXT,
  root_cause TEXT,
  change_summary TEXT,
  verification TEXT,
  requester_reply_draft TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (commit_hash IS NULL OR commit_hash ~ '^[0-9a-fA-F]{7,64}$')
);
CREATE INDEX feedback_evidence_feedback_idx ON feedback_evidence(feedback_id, created_at);
