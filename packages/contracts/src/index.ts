export const FEEDBACK_KINDS = ['bug', 'improvement', 'ai', 'other'] as const;
export { sanitizeSnapshot, maskSnapshotText, snapshotBody, snapshotHtml, SNAPSHOT_CSP, type StaticNode } from './snapshot.js';
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_STATUSES = [
  'received', 'review', 'progress', 'done', 'hold', 're_requested'
] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const FEEDBACK_TRANSITIONS: Readonly<Record<FeedbackStatus, readonly FeedbackStatus[]>> = {
  received: ['review', 'hold'], review: ['progress', 'hold'], progress: ['done', 'hold'],
  done: [], hold: ['review'], re_requested: ['review']
};

export const NOTIFICATION_TYPES = [
  'mention', 'comment', 'reply', 'assigned', 're_requested'
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export type FeedbackVisibility = 'public' | 'internal';
export type ProjectRole = 'member' | 'admin';

export const PROJECT_TYPES = ['web', 'desktop', 'cli', 'ai'] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

export interface ProjectProfile {
  name: string;
  description: string;
  project_type: ProjectType;
  technology_stack: string[];
  repository_url: string | null;
  workspaces: { computer: string; directory: string }[];
  ai_tools: string[];
}

export interface DevelopmentSession {
  tool: string;
  session_id: string;
  model: string | null;
  working_directory: string;
  activity_at: string;
}

export interface DashboardProject extends ProjectProfile {
  id: string;
  project_key: string;
  role: ProjectRole;
  profile_version: number;
  feedback_counts: Partial<Record<FeedbackStatus, number>>;
  latest_activity_at: string | null;
}

interface WebFeedbackContext {
  source?: 'web';
  path: string;
  screen_id?: string;
  app_version?: string;
  viewport?: { width: number; height: number };
  scroll?: { x: number; y: number };
}

export interface NativeEnvironment {
  os: string;
  architecture?: string;
  runtime?: string;
}

export type FeedbackContext = WebFeedbackContext | {
  source: 'native';
  app_version: string;
  environment: NativeEnvironment;
};

export interface FeedbackCreateRequest {
  project_key: string;
  kind: FeedbackKind;
  title: string;
  content: string;
  client_submission_id: string;
  context: FeedbackContext;
}

export interface FeedbackRecord {
  id: string;
  project_id: string;
  project_key: string;
  requester_id: string;
  requester_name: string;
  assignee_id: string | null;
  assignee_name: string | null;
  kind: FeedbackKind;
  title: string;
  content: string;
  status: FeedbackStatus;
  version: number;
  created_at: string;
  updated_at: string;
  context: {
    source?: 'native';
    environment?: NativeEnvironment;
    path: string | null;
    screen_id: string | null;
    app_version: string | null;
    viewport?: { width: number; height: number };
    scroll?: { x: number; y: number };
    browser?: string;
  };
}

export interface FeedbackListResponse {
  items: FeedbackRecord[];
  page: number;
  limit: number;
  total: number;
}

export interface FeedbackAsset {
  id: string;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  kind: 'attachment' | 'comment_attachment' | 'before' | 'after';
  visibility: FeedbackVisibility;
  created_at: string;
}

export interface FeedbackSnapshot {
  id: string;
  target_selector: string | null;
  target_rect: { x: number; y: number; width: number; height: number } | null;
  capture_status: 'unknown' | 'captured' | 'partial' | 'failed';
  capture_note: string | null;
  captured_at: string;
  has_dom: boolean;
  has_html: boolean;
  has_image: boolean;
}

export interface FeedbackDetail extends FeedbackRecord {
  assets: FeedbackAsset[];
  snapshots: FeedbackSnapshot[];
}

export interface FeedbackEvidence {
  id: string;
  author_id: string;
  author_name: string;
  before_asset_id: string | null;
  after_asset_id: string | null;
  commit_hash: string | null;
  commit_message: string | null;
  root_cause: string;
  change_summary: string;
  verification: string;
  requester_reply_draft: string | null;
  created_at: string;
}

export interface FeedbackCommentCreateRequest {
  content: string;
  visibility: FeedbackVisibility;
  mentioned_user_ids: string[];
}

export interface FeedbackComment {
  id: string;
  author_id: string;
  author_name: string;
  author_kind: 'requester' | 'member';
  content: string;
  visibility: FeedbackVisibility;
  created_at: string;
  mentions: { user_id: string; display_name: string }[];
}

export interface FeedbackEvent {
  id: string;
  actor_id: string | null;
  actor_name: string | null;
  event_type: 'created' | 'assigned' | 'status_changed' | 're_requested' | 'exported' | 'evidence_added';
  payload: { from?: string | null; to?: string | null; status?: string };
  from_name: string | null;
  to_name: string | null;
  created_at: string;
}

export interface FeedbackDiscussion {
  items: FeedbackComment[];
  events: FeedbackEvent[];
  page: number;
  limit: number;
  total: number;
}

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = { received: '접수', review: '검토 중', progress: '진행 중', done: '반영됨', hold: '보류', re_requested: '재요청' };

export function feedbackEventLabel(event: FeedbackEvent) {
  if (event.event_type === 'created') return '피드백 접수';
  if (event.event_type === 'assigned') return `담당자 변경: ${event.from_name ?? '미배정'} → ${event.to_name ?? '미배정'}`;
  if (event.event_type === 'status_changed') return `상태 변경: ${FEEDBACK_STATUS_LABELS[event.payload.from as FeedbackStatus] ?? '미확인'} → ${FEEDBACK_STATUS_LABELS[event.payload.to as FeedbackStatus] ?? '미확인'}`;
  if (event.event_type === 're_requested') return '의뢰자 재요청';
  if (event.event_type === 'evidence_added') return '수정 결과 기록';
  return '개발 인수인계 ZIP 생성';
}

export interface FeedbackNotification {
  id: string;
  type: NotificationType;
  feedback_id: string;
  comment_id: string | null;
  project_key: string;
  feedback_title: string;
  actor_name: string | null;
  comment_preview: string | null;
  created_at: string;
  read_at: string | null;
}

export interface NotificationList {
  items: FeedbackNotification[];
  page: number;
  limit: number;
  total: number;
}

export interface ApiErrorResponse {
  error: { code: string; message: string };
}

export const FEEDBACK_KIND_LABELS: Record<FeedbackKind, string> = { bug: '버그', improvement: '개선 제안', ai: 'AI 품질', other: '기타' };

const dateTime = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });
export const formatDateTime = (value: string) => dateTime.format(new Date(value));

export function conversationEntries(discussion: FeedbackDiscussion, visibility: FeedbackVisibility) {
  const comments = discussion.items.filter((comment) => comment.visibility === visibility).map((comment) => ({ id: comment.id, at: comment.created_at, comment, event: undefined }));
  const events = visibility === 'internal' ? [] : discussion.events.map((event) => ({ id: event.id, at: event.created_at, event, comment: undefined }));
  return [...comments, ...events].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

export function mentionQuery(text: string, caret: number): string | null {
  return /(?:^|\s)@([^\s@]*)$/.exec(text.slice(0, caret))?.[1] ?? null;
}

export function insertMention(text: string, caret: number, name: string) {
  const before = text.slice(0, caret).replace(/@[^\s@]*$/, `@${name} `);
  return { text: before + text.slice(caret).replace(/^ /, ''), caret: before.length };
}
