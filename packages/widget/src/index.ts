import { FEEDBACK_KIND_LABELS, FEEDBACK_STATUS_LABELS, conversationEntries, feedbackEventLabel, formatDateTime, type FeedbackCreateRequest, type FeedbackDiscussion, type FeedbackListResponse, type FeedbackRecord, type NotificationList } from '@feedback-hub/contracts';
import { canvasPng, maskEditor, prepareImage, prepareScreen, type CapturedEvidence, type CaptureTarget } from './capture';
import { WidgetError, widgetClient } from './client';
import { mentionField } from './mentions';
import { pickElement } from './picker';
import { launcher, markup, styles } from './view';

export interface FeedbackWidgetOptions {
  apiBaseUrl: string;
  projectKey: string;
  getToken: () => Promise<string>;
  screenId?: string;
  appVersion?: string;
}

export interface FeedbackWidgetController {
  updateContext(next: { screenId?: string; appVersion?: string }): void;
  destroy(): void;
}

type Paged = { page: number; limit: number; total: number };
interface Submission { request: FeedbackCreateRequest; evidence: { image: Blob; capture: CapturedEvidence; dom: CapturedEvidence['dom'] } | null; feedbackId?: string; imageId?: string }

let activeWidget: FeedbackWidgetController | null = null;

const create = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
  const node = document.createElement(tag);
  node.className = className; node.textContent = text;
  return node;
};
const statusChip = (chip: HTMLElement, status: FeedbackRecord['status']) => { chip.dataset.state = status; chip.textContent = FEEDBACK_STATUS_LABELS[status]; return chip; };

export function initFeedbackWidget(options: FeedbackWidgetOptions): FeedbackWidgetController {
  if (!options.apiBaseUrl || !options.projectKey || typeof options.getToken !== 'function') throw new Error('FeedbackWidget 초기화 옵션 누락');
  const { projectKey } = options;
  const lifetime = new AbortController();
  const request = widgetClient(options.apiBaseUrl, options.getToken, lifetime.signal);
  activeWidget?.destroy();

  const host = document.createElement('feedback-hub-root'), shadow = host.attachShadow({ mode: 'open' });
  const style = create('style', '', styles), button = create('button', 'launcher'), panel = create('section', 'panel');
  button.type = 'button'; button.innerHTML = launcher; button.setAttribute('aria-expanded', 'false');
  panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', '피드백'); panel.innerHTML = markup;

  const find = <T extends HTMLElement = HTMLElement>(selector: string) => panel.querySelector<T>(selector)!;
  const action = (name: string) => find<HTMLButtonElement>(`[data-action=${name}]`);
  const on = (name: string, listener: () => void) => action(name).addEventListener('click', () => { if (!destroyed) listener(); });
  const body = find('.body'), form = find<HTMLFormElement>('form'), preview = find('.preview'), mine = find('.mine'), article = find('article'), notices = find('.widget-notifications');
  const alert = find('[role=alert]'), status = find('.body>[role=status]'), reviewed = find<HTMLInputElement>('input[name=reviewed]');
  const comment = find<HTMLTextAreaElement>('textarea[name=comment-content]'), remaining = find<HTMLTextAreaElement>('textarea[name=re-request-content]');
  const mentions = mentionField(find('.mention-field'), find('.selected-mentions'));

  let context = { screenId: options.screenId, appVersion: options.appVersion };
  let destroyed = false, busy = false, stopPicking = () => {};
  let capture: CapturedEvidence | null = null, editor: HTMLElement | null = null;
  let submission: Submission | null = null, draftKey = '', submissionId = crypto.randomUUID();
  let feedback: FeedbackRecord | null = null, pendingComment: { body: string; key: string } | null = null;
  let filter = 'all', returnTo: () => void = () => {};
  const pages: Record<string, Paged> = {};

  const showError = (message: string) => { alert.textContent = message; alert.hidden = false; body.scrollTop = 0; };
  const show = (section: HTMLElement, tab: 'write' | 'mine' | 'notifications') => {
    for (const item of [form, preview, mine, article, notices]) item.hidden = item !== section;
    for (const name of ['write', 'mine', 'notifications']) action(name).setAttribute('aria-current', String(name === tab));
    body.scrollTop = 0;
  };
  const showPage = (name: string, value: Paged, unit: string) => {
    pages[name] = value;
    const first = value.total ? (value.page - 1) * value.limit + 1 : 0;
    find(`[data-${name}-page]`).textContent = `${first}–${Math.min(value.page * value.limit, value.total)} / ${value.total}${unit}`;
    action(`${name}-previous`).disabled = value.page <= 1;
    action(`${name}-next`).disabled = value.page * value.limit >= value.total;
  };
  const showUnread = (count: number) => {
    const badge = find('.badge');
    badge.textContent = String(count); badge.hidden = !count;
    action('notifications').setAttribute('aria-label', `알림 ${count}개`);
  };
  const loadUnread = async () => showUnread((await request<{ count: number }>('/notifications/unread-count')).count);
  const run = async (work: () => Promise<void>) => {
    if (busy || destroyed) return;
    const focused = shadow.activeElement as HTMLElement | null;
    busy = true; alert.hidden = true; status.textContent = '';
    panel.setAttribute('aria-busy', 'true'); body.inert = true;
    try { await work(); }
    catch (error) { if (!destroyed) showError(error instanceof WidgetError ? error.message : '연결을 확인한 뒤 다시 시도해 주세요.'); }
    finally {
      busy = false;
      if (!destroyed) {
        panel.setAttribute('aria-busy', 'false'); body.inert = false;
        if (!shadow.activeElement && !panel.hidden) (focused?.checkVisibility() ? focused : body.querySelector<HTMLElement>('form:not([hidden]) input[name=title],article:not([hidden]) h3') ?? find('.tabs [aria-current=true]')).focus({ preventScroll: true });
      }
    }
  };

  const write = () => {
    if (editor) { editor.inert = false; find('[data-canvas]').replaceChildren(editor); }
    show(form, 'write');
  };
  const clearCapture = () => {
    capture = null; editor = null; reviewed.checked = false; find<HTMLInputElement>('input[name=image]').value = '';
    find('[data-canvas]').replaceChildren(); find('[data-preview-canvas]').replaceChildren(); find('[data-dom]').textContent = '';
    find('.evidence').hidden = true;
  };
  const setCapture = (value: CapturedEvidence) => {
    capture = value; reviewed.checked = false;
    editor = maskEditor(value.canvas, () => { reviewed.checked = false; });
    find('[data-canvas]').replaceChildren(editor);
    find('[data-capture-note]').textContent = value.note;
    find('[data-dom]').textContent = value.dom ? JSON.stringify(value.dom, null, 2) : '';
    find('[data-structure]').hidden = !value.dom;
    find('.evidence').hidden = false;
  };
  const captureScreen = (target?: CaptureTarget) => run(async () => {
    try { setCapture(prepareScreen(target)); } catch { throw new WidgetError('화면을 캡처하지 못했습니다. 이미지를 직접 첨부해 주세요.'); }
  });

  const loadDiscussion = async (page?: number, focusId?: string | null) => {
    if (!feedback) return;
    const discussion = await request<FeedbackDiscussion>(`/feedback/${feedback.id}/comments${page ? `?page=${page}` : focusId ? `?focus_comment_id=${focusId}` : ''}`);
    if (destroyed) return;
    mentions.people.clear();
    if (feedback.assignee_id && feedback.assignee_name) mentions.people.set(feedback.assignee_id, feedback.assignee_name);
    find('.widget-conversation').replaceChildren(...conversationEntries(discussion, 'public').map((entry) => {
      const time = create('time', '', formatDateTime(entry.at));
      if (entry.event) { const item = create('div', 'system-event', `${feedbackEventLabel(entry.event)} `); item.append(time); return item; }
      const { comment } = entry, item = create('div', `comment ${comment.author_kind}${comment.id === focusId ? ' focused' : ''}`);
      item.dataset.commentId = comment.id;
      item.append(create('strong', '', comment.author_name), create('p', '', comment.content), time);
      if (comment.author_kind === 'member') mentions.people.set(comment.author_id, comment.author_name);
      for (const person of comment.mentions) mentions.people.set(person.user_id, person.display_name);
      return item;
    }));
    showPage('discussion', discussion, '개'); find('[data-discussion-page]').parentElement!.hidden = discussion.total <= discussion.limit;
    if (focusId) find(`[data-comment-id="${focusId}"]`)?.scrollIntoView({ block: 'center' });
  };
  const openFeedback = async (id: string, commentId?: string | null) => {
    const detail = await request<FeedbackRecord>(`/feedback/${encodeURIComponent(id)}`);
    if (destroyed) return;
    if (feedback?.id !== detail.id) { mentions.clear(); remaining.value = ''; }
    feedback = detail;
    article.querySelector('h3')!.textContent = detail.title; article.querySelector('.preview-content')!.textContent = detail.content;
    statusChip(find('[data-detail-status]'), detail.status);
    find('.re-request-box').hidden = !['done', 'hold'].includes(detail.status);
    show(article, returnTo === openNotifications ? 'notifications' : 'mine');
    await loadDiscussion(undefined, commentId);
  };
  const loadMine = (page: number) => run(async () => {
    const result = await request<FeedbackListResponse>(`/feedback?${new URLSearchParams({ project_key: projectKey, page: String(page) })}`);
    if (destroyed) return;
    find('.records').replaceChildren(...result.items.map((record) => {
      const item = create('button'), row = create('span', 'row');
      item.type = 'button'; row.append(create('small', '', formatDateTime(record.created_at)), statusChip(create('span', 'chip'), record.status));
      item.append(row, create('span', '', record.title));
      item.addEventListener('click', () => { returnTo = openMine; void run(() => openFeedback(record.id)); });
      return item;
    }));
    if (!result.items.length) find('.records').textContent = '접수된 피드백이 없습니다.';
    showPage('list', result, '건'); show(mine, 'mine');
  });
  const loadNotifications = async (page: number) => {
    const [list] = await Promise.all([request<NotificationList>(`/notifications?filter=${filter}&page=${page}`), loadUnread()]);
    if (destroyed) return;
    const records = find('.notification-records');
    records.replaceChildren(...list.items.map((notification) => {
      const item = create('button');
      item.type = 'button';
      item.append(create('small', '', formatDateTime(notification.created_at)), create('span', notification.read_at ? '' : 'unread', notification.feedback_title), create('small', '', notification.comment_preview ?? '처리 이력'));
      item.addEventListener('click', () => { returnTo = openNotifications; void run(async () => {
        await request(`/notifications/${notification.id}/read`, {}, 'PATCH');
        await Promise.all([openFeedback(notification.feedback_id, notification.comment_id), loadUnread()]);
      }); });
      return item;
    }));
    if (!list.items.length) records.textContent = '알림이 없습니다.';
    showPage('notification', list, '개'); show(notices, 'notifications');
  };
  const openMine = () => { void loadMine(pages.list?.page ?? 1); };
  const openNotifications = () => { void run(() => loadNotifications(pages.notification?.page ?? 1)); };

  const close = () => { panel.hidden = true; button.setAttribute('aria-expanded', 'false'); button.focus(); };
  button.addEventListener('click', () => {
    if (!panel.hidden) return close();
    panel.hidden = false; button.setAttribute('aria-expanded', 'true');
    (form.hidden ? action('close') : find('input[name=title]')).focus();
  });
  panel.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } });
  on('close', close);
  on('write', () => { if (busy) return; if (submission?.feedbackId) show(preview, 'write'); else write(); });
  on('back', write);
  on('mine', () => void loadMine(1));
  on('list', () => returnTo());
  on('notifications', () => void run(() => loadNotifications(1)));
  on('notification-read-all', () => void run(async () => { await request('/notifications/read-all', {}, 'PATCH'); await loadNotifications(1); }));
  const filters = [...notices.querySelectorAll<HTMLButtonElement>('[data-filter]')];
  filters.forEach((item, index) => item.addEventListener('click', () => {
    if (busy) return;
    filter = item.dataset.filter!; item.parentElement!.style.setProperty('--index', String(index));
    for (const other of filters) other.setAttribute('aria-pressed', String(other === item));
    void run(() => loadNotifications(1));
  }));
  const loaders: Record<string, (page: number) => void> = { list: (page) => void loadMine(page), discussion: (page) => void run(() => loadDiscussion(page)), notification: (page) => void run(() => loadNotifications(page)) };
  for (const [name, load] of Object.entries(loaders)) {
    on(`${name}-previous`, () => load(pages[name].page - 1));
    on(`${name}-next`, () => load(pages[name].page + 1));
  }

  comment.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.defaultPrevented) return;
    event.preventDefault(); action('comment').click();
  });
  on('comment', () => void run(async () => {
    if (!feedback || !comment.reportValidity()) return;
    if (!comment.value.trim()) throw new WidgetError('댓글 내용을 입력해 주세요.');
    const content = { content: comment.value, visibility: 'public', mentioned_user_ids: mentions.ids() };
    const key = JSON.stringify([feedback.id, content]);
    if (pendingComment?.body !== key) pendingComment = { body: key, key: crypto.randomUUID() };
    await request(`/feedback/${feedback.id}/comments`, { ...content, client_submission_id: pendingComment.key });
    pendingComment = null;
    if (destroyed) return;
    mentions.clear(); await loadDiscussion();
    find('.widget-conversation').lastElementChild?.scrollIntoView({ block: 'nearest' });
  }));
  on('re-request', () => void run(async () => {
    if (!feedback) return;
    const { id, version } = feedback;
    await request(`/feedback/${id}/re-request`, { expected_version: version, content: remaining.value });
    if (destroyed) return;
    remaining.value = ''; await openFeedback(id); status.textContent = '재요청이 접수되었습니다.';
  }));

  on('clear-capture', clearCapture);
  on('capture', () => void captureScreen());
  on('pick', () => {
    if (busy) return;
    stopPicking(); panel.hidden = true; button.hidden = true;
    stopPicking = pickElement(shadow, lifetime.signal, (target) => {
      if (destroyed) return;
      panel.hidden = false; button.hidden = false; action('pick').focus();
      if (target === 'private') showError('입력란과 비공개 영역은 캡처할 수 없습니다. 다른 요소를 선택해 주세요.');
      else if (target) void captureScreen(target);
    });
  });
  find<HTMLInputElement>('input[name=image]').addEventListener('change', (event) => void run(async () => {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try { setCapture(await prepareImage(file)); } catch { throw new WidgetError('10 MiB 이하의 PNG, JPEG, WebP 이미지를 선택해 주세요.'); }
  }));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(form), title = String(fields.get('title')).trim(), content = String(fields.get('content')), kind = fields.get('kind') as FeedbackCreateRequest['kind'];
    if (!title || !content.trim()) return showError('제목과 내용을 입력해 주세요.');
    if (capture && !reviewed.checked) { showError('이미지에서 민감정보를 가렸는지 확인해 주세요.'); return reviewed.focus(); }
    void run(async () => {
      const evidence = capture && { image: await canvasPng(capture.canvas), capture, dom: fields.has('include-dom') ? capture.dom : undefined };
      if (destroyed) return;
      const draft = { project_key: projectKey, kind, title, content, context: { path: location.pathname, screen_id: context.screenId, app_version: context.appVersion,
        viewport: { width: innerWidth, height: innerHeight }, scroll: { x: Math.round(scrollX), y: Math.round(scrollY) } } };
      const key = JSON.stringify(draft);
      if (draftKey && draftKey !== key) submissionId = crypto.randomUUID();
      draftKey = key; submission = { request: { ...draft, client_submission_id: submissionId }, evidence };
      preview.querySelector('h3')!.textContent = title; preview.querySelector('.preview-content')!.textContent = content;
      find('[data-kind]').textContent = FEEDBACK_KIND_LABELS[kind];
      find('[data-context]').textContent = [draft.context.path, context.screenId].filter(Boolean).join(' · ');
      if (editor) { editor.inert = true; find('[data-preview-canvas]').replaceChildren(editor); }
      action('back').disabled = false; show(preview, 'write'); body.inert = false; action('send').focus();
    });
  });
  on('send', () => void run(async () => {
    const current = submission;
    if (!current) return;
    current.feedbackId ??= (await request<FeedbackRecord>('/feedback', current.request)).id;
    if (destroyed) return;
    if (current.evidence) {
      const { image, capture, dom } = current.evidence;
      try {
        current.imageId ??= (await request<{ id: string }>(`/feedback/${current.feedbackId}/assets?filename=capture.png`, image)).id;
        await request(`/feedback/${current.feedbackId}/snapshots`, { dom, image_asset_id: current.imageId, target: capture.target, reviewed: true, capture_status: capture.partial ? 'partial' : 'captured' });
      } catch (error) {
        action('back').disabled = true;
        status.textContent = '피드백은 접수되었고 화면 자료 전송이 미완료입니다. 다시 전송하면 화면 자료만 보냅니다.';
        throw error;
      }
      if (destroyed) return;
    }
    submission = null; draftKey = ''; submissionId = crypto.randomUUID(); form.reset(); clearCapture(); write();
    status.textContent = '피드백이 접수되었습니다.';
  }));

  shadow.append(style, button, panel);
  document.body.append(host);

  const controller: FeedbackWidgetController = {
    updateContext(next) {
      context = { ...context, ...next };
      if (destroyed || busy || submission?.feedbackId) return;
      clearCapture();
      if (!preview.hidden) write();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true; lifetime.abort(); stopPicking(); host.remove(); panel.replaceChildren(); shadow.replaceChildren();
      capture = null; editor = null; submission = null; feedback = null; mentions.people.clear();
      if (activeWidget === controller) activeWidget = null;
    }
  };
  activeWidget = controller;
  return controller;
}

export { initFeedbackWidget as init };
