-- 프로젝트별 외부 신원 매핑
CREATE TABLE user_identities (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (length(trim(provider)) > 0),
  external_subject TEXT NOT NULL CHECK (length(trim(external_subject)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, external_subject),
  UNIQUE (user_id, provider)
);

-- 호스트 연동별 인증 설정 (서명 비밀키 값은 DB 저장 금지)
CREATE TABLE project_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  provider_key TEXT NOT NULL,
  issuer TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'feedback-hub',
  secret_env_name TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, provider_key),
  UNIQUE (project_id, issuer)
);

-- Hub 내부 계정 (Argon2id 해시 사용)
CREATE TABLE local_credentials (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  login_name TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  disabled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- HttpOnly 세션 쿠키의 서버 측 해시 저장
CREATE TABLE admin_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX admin_sessions_user_expires_idx ON admin_sessions(user_id, expires_at);

-- 동시 상태 변경 감지 및 접수 재시도 멱등키
ALTER TABLE feedback ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1);
ALTER TABLE feedback ADD COLUMN client_submission_id UUID;
CREATE UNIQUE INDEX feedback_submission_unique_idx ON feedback(project_id, requester_id, client_submission_id) WHERE client_submission_id IS NOT NULL;

-- 담당자는 같은 프로젝트 구성원으로 제한
ALTER TABLE feedback ADD CONSTRAINT feedback_assignee_project_member_fk
  FOREIGN KEY (project_id, assignee_id)
  REFERENCES project_members(project_id, user_id);

-- DOM 정적 사본과 복원 결과 기록
ALTER TABLE feedback_snapshots ADD COLUMN static_html_object_key TEXT;
ALTER TABLE feedback_snapshots ADD COLUMN capture_status TEXT NOT NULL DEFAULT 'unknown'
  CHECK (capture_status IN ('unknown', 'captured', 'partial', 'failed'));
ALTER TABLE feedback_snapshots ADD COLUMN capture_note TEXT;

-- 추가 조회 인덱스
CREATE INDEX feedback_project_status_created_idx ON feedback(project_id, status, created_at DESC);
CREATE INDEX notifications_recipient_unread_idx ON notifications(recipient_id, created_at DESC)
  WHERE read_at IS NULL;
