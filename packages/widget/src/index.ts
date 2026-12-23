import { FEEDBACK_KINDS, FEEDBACK_STATUS_LABELS, feedbackEventLabel, type FeedbackCreateRequest, type FeedbackListResponse, type FeedbackRecord, type FeedbackDiscussion, type NotificationList } from '@feedback-hub/contracts';
import { maskControls, canvasPng, prepareImage, prepareScreen, type CapturedEvidence, type CaptureTarget } from './capture';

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

let activeWidget: FeedbackWidgetController | null = null;

export function initFeedbackWidget(options: FeedbackWidgetOptions): FeedbackWidgetController {
  if (!options.apiBaseUrl || !options.projectKey || typeof options.getToken !== 'function') {
    throw new Error('FeedbackWidget 초기화 옵션 누락');
  }

  const endpoint = new URL(options.apiBaseUrl, location.href);
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
      !(endpoint.protocol === 'https:' || (endpoint.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname)))) {
    throw new Error('FeedbackWidget API 주소 확인 필요');
  }
  const baseUrl = endpoint.href.replace(/\/$/, '');
  const projectKey = options.projectKey;
  const { getToken } = options;
  activeWidget?.destroy();

  const host = document.createElement('feedback-hub-root');
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
    :host{font:14px 'Pretendard Variable',Pretendard,sans-serif;color:#26364b;line-height:1.5}
    *{box-sizing:border-box} [hidden]{display:none!important} button,input,textarea,select{font:inherit}
    :focus-visible{outline:3px solid #1253a8;outline-offset:3px}summary{cursor:pointer}
    button{cursor:pointer;border:1px solid #b7c4d8;border-radius:7px;background:white;color:#26364b;padding:9px 12px}
    button:disabled{opacity:.6;cursor:wait} input,textarea,select{width:100%;min-width:0;padding:9px;border:1px solid #b7c4d8;border-radius:6px;background:white;color:#26364b}
    label{display:grid;gap:5px}form{display:grid;gap:12px}h2{font-size:19px;margin:0}h3{font-size:16px}
    .launcher{position:fixed;z-index:2147483000;right:12px;bottom:16px;border:0;border-radius:30px;color:white;background:#305d9a;padding:13px 18px}
    .panel{position:fixed;z-index:2147483001;right:12px;bottom:74px;width:min(420px,calc(100vw - 24px));max-height:calc(100dvh - 90px);overflow:auto;background:white;border:1px solid #dce4ed;border-radius:12px;padding:18px;box-shadow:0 8px 25px #12233c28;overflow-wrap:anywhere}
    .top,.actions{display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center}.tabs{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0}
    .preview-content{white-space:pre-wrap} [role=alert]{color:#a32323}.records{display:grid;gap:8px}.records button{text-align:left;overflow-wrap:anywhere}
    fieldset{min-width:0;border:1px solid #dce4ed;padding:10px}fieldset .actions{justify-content:start;margin:8px 0}.capture canvas{display:block;max-width:100%;height:auto;touch-action:none;cursor:crosshair;border:1px solid #b7c4d8}.capture pre{max-height:180px;overflow:auto;white-space:pre-wrap;font-size:11px}.capture label{display:flex;align-items:start;gap:7px}.capture input[type=checkbox]{width:auto;margin-top:5px}
    .widget-conversation{display:grid;gap:10px;margin:14px 0}.comment{max-width:90%;padding:10px;border-radius:9px;background:#edf4ff;justify-self:end;overflow-wrap:anywhere}.comment.requester{justify-self:start;background:#f3f5f8}.comment p{white-space:pre-wrap;margin:4px 0}.system-event{justify-self:center;text-align:center;font-size:12px;color:#66768a}.widget-conversation time{display:block;font-size:11px;color:#66768a}.comment-compose{display:grid;gap:10px}.selected-mentions{font-size:12px}
  `;
  const button = document.createElement('button');
  button.textContent = '피드백';
  button.type = 'button';
  button.className = 'launcher';
  button.setAttribute('aria-label', '피드백 창 열기');
  button.setAttribute('aria-expanded', 'false');
  const panel = document.createElement('section');
  panel.className = 'panel'; panel.hidden = true;
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', '피드백');
  panel.innerHTML = `
    <div class="top"><h2>피드백</h2><button type="button" data-action="close">닫기</button></div>
    <div class="tabs"><button type="button" data-action="write">작성</button><button type="button" data-action="mine">내 피드백 새로고침</button><button type="button" data-action="notifications">알림</button></div>
    <p role="alert" hidden></p><p role="status" aria-live="polite"></p>
    <form>
      <label>유형<select name="kind"><option value="bug">버그</option><option value="improvement">개선 제안</option><option value="ai">AI 품질</option><option value="other">기타</option></select></label>
      <label>제목<input name="title" maxlength="160" required></label>
      <label>내용<textarea name="content" rows="4" maxlength="10000" required></textarea></label>
      <p>문제 위치: <span data-location></span></p>
      <fieldset class="capture"><legend>화면 자료 (선택)</legend><p>입력값과 비공개 영역은 수집하지 않습니다. 이미지는 드래그하거나 숫자를 입력해 가리세요. DOM 자료도 확인하세요.</p>
        <div class="actions"><button type="button" data-action="pick">문제 요소 선택</button><button type="button" data-action="capture">현재 화면 준비</button><button type="button" data-action="clear-capture">자료 제외</button></div>
        <label>이미지 직접 첨부<input type="file" name="image" accept="image/png,image/jpeg,image/webp"></label>
        <p data-capture-note></p><div data-canvas></div>
        <label><input type="checkbox" name="include-dom" checked>DOM 구조 자료 포함</label>
        <details><summary>마스킹된 DOM 확인</summary><pre data-dom></pre></details>
        <label><input type="checkbox" name="reviewed">이미지와 DOM의 민감정보 마스킹을 최종 확인했습니다.</label>
      </fieldset>
      <button type="submit">전송 전 미리보기</button>
    </form>
    <section class="preview" hidden><h3></h3><p data-kind></p><p class="preview-content"></p><p data-context></p><div class="capture" data-preview-canvas></div><p>표시 내용을 검토한 뒤 전송하세요.</p>
      <div class="actions"><button type="button" data-action="back">수정</button><button type="button" data-action="send">피드백 전송</button></div>
    </section>
    <section class="mine" hidden><h3>내 피드백</h3><div class="records"></div><p data-page></p>
      <div class="actions"><button type="button" data-action="previous">이전</button><button type="button" data-action="next">다음</button></div>
      <article hidden><h3></h3><p class="preview-content"></p><p data-detail-status></p>
        <div class="widget-discussion"><h4>공개 대화</h4><button type="button" data-action="discussion-refresh">대화 새로고침</button><div class="widget-conversation"></div>
          <p data-discussion-page></p><div class="actions"><button type="button" data-action="discussion-previous">이전 대화</button><button type="button" data-action="discussion-next">다음 대화</button></div>
          <div class="comment-compose"><label>공개 댓글<textarea name="comment-content" maxlength="5000" rows="3" required></textarea></label>
            <label>공개 참여자 멘션<input name="mention-query" list="feedback-widget-mentions" autocomplete="off"></label><datalist id="feedback-widget-mentions"></datalist>
            <button type="button" data-action="mention">멘션 추가</button><div class="selected-mentions"></div><button type="button" data-action="comment">공개 댓글 등록</button>
          </div>
        </div>
        <section class="re-request-box" hidden><h4>재요청</h4><label>남아 있는 문제 (선택)<textarea name="re-request-content" maxlength="5000" rows="3"></textarea></label><button type="button" data-action="re-request">재요청</button></section>
      </article>
    </section>
    <section class="widget-notifications" hidden><h3>내 알림</h3><p data-unread></p><label>알림 필터<select name="notification-filter"><option value="all">전체</option><option value="mentions">멘션</option><option value="unread">미확인</option></select></label>
      <div class="actions"><button type="button" data-action="notification-refresh">알림 새로고침</button><button type="button" data-action="notification-read-all">모두 읽음</button></div>
      <div class="notification-records records"></div><p data-notification-page></p><div class="actions"><button type="button" data-action="notification-previous">이전 알림</button><button type="button" data-action="notification-next">다음 알림</button></div>
    </section>`;

  let context = { screenId: options.screenId, appVersion: options.appVersion };
  let destroyed = false;
  let busy = false;
  let page = 1;
  let prepared: FeedbackCreateRequest | null = null;
  let capture: CapturedEvidence | null = null;
  let target: CaptureTarget | undefined;
  let evidence: { image: Blob; dom?: CapturedEvidence['dom']; target?: CaptureTarget; partial: boolean } | null = null;
  let pendingFeedbackId: string | null = null;
  let uploadedImageId: string | null = null;
  let stopPicking = () => {};
  let currentFeedback: FeedbackRecord | null = null;
  let discussion: FeedbackDiscussion | null = null;
  let discussionPage: number | undefined;
  let discussionFocusId: string | null = null;
  let notifications: NotificationList | null = null;
  let notificationPage = 1;
  const participants = new Map<string, string>();
  let commentMentions: string[] = [];
  let pendingComment: { body: string; key: string } | null = null;
  let previousPayload = '';
  let submissionId = crypto.randomUUID();
  const abort = new AbortController();
  const find = <T extends HTMLElement>(selector: string) => panel.querySelector<T>(selector)!;
  const form = find<HTMLFormElement>('form');
  const preview = find<HTMLElement>('.preview');
  const mine = find<HTMLElement>('.mine');
  const alert = find<HTMLElement>('[role=alert]');
  const status = find<HTMLElement>('[role=status]');
  const action = (name: string) => find<HTMLButtonElement>(`[data-action=${name}]`);
  const showError = (message: string) => { alert.textContent = message; alert.hidden = false; };
  const showLocation = () => { find('[data-location]').textContent = `${location.pathname}${context.screenId ? ` · ${context.screenId}` : ''}`; };
  const write = () => { form.hidden = false; preview.hidden = true; mine.hidden = true; find<HTMLElement>('.widget-notifications').hidden = true; showLocation(); if (capture) { capture.canvas.style.pointerEvents = 'auto'; find('[data-canvas]').prepend(capture.canvas); } };
  const close = () => { panel.hidden = true; button.setAttribute('aria-expanded', 'false'); button.focus(); };
  const clearCapture = () => {
    capture = null; target = undefined; evidence = null; uploadedImageId = null;
    find('[data-canvas]').replaceChildren(); find('[data-preview-canvas]').replaceChildren(); find('[data-dom]').textContent = ''; find('[data-capture-note]').textContent = '';
    find<HTMLInputElement>('input[name=reviewed]').checked = false;
    find<HTMLInputElement>('input[name=image]').value = '';
  };
  const setCapture = (value: CapturedEvidence) => {
    capture = value; evidence = null; uploadedImageId = null;
    find('[data-capture-note]').textContent = value.note;
    find('[data-canvas]').replaceChildren(value.canvas, maskControls(value.canvas, () => {
      find<HTMLInputElement>('input[name=reviewed]').checked = false;
      evidence = null; uploadedImageId = null;
    }));
    find('[data-dom]').textContent = value.dom ? JSON.stringify(value.dom, null, 2) : 'DOM 자료 없음';
    find<HTMLInputElement>('input[name=reviewed]').checked = false;
    let start: { x: number; y: number } | null = null;
    const point = (event: PointerEvent) => { const rect = value.canvas.getBoundingClientRect(); return { x: (event.clientX - rect.x) * value.canvas.width / rect.width, y: (event.clientY - rect.y) * value.canvas.height / rect.height }; };
    value.canvas.addEventListener('pointerdown', (event) => { start = point(event); value.canvas.setPointerCapture(event.pointerId); }, { signal: abort.signal });
    value.canvas.addEventListener('pointerup', (event) => {
      if (!start) return;
      const end = point(event), drawing = value.canvas.getContext('2d')!;
      drawing.fillStyle = 'black'; drawing.fillRect(Math.min(start.x, end.x), Math.min(start.y, end.y), Math.abs(start.x - end.x), Math.abs(start.y - end.y));
      start = null; find<HTMLInputElement>('input[name=reviewed]').checked = false;
    }, { signal: abort.signal });
  };
  const run = async (work: () => Promise<void>) => {
    if (busy || destroyed) return;
    busy = true; alert.hidden = true; status.textContent = '처리 중…';
    panel.querySelectorAll<HTMLButtonElement>('button:not([data-action=close])').forEach((item) => { item.disabled = true; });
    panel.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input,textarea,select').forEach((item) => { item.disabled = true; });
    try { await work(); }
    catch (error) { if (!destroyed) showError(error instanceof WidgetError ? error.message : '요청을 완료하지 못했습니다. 연결을 확인하고 다시 시도하세요.'); }
    finally {
      busy = false;
      if (!destroyed) {
        status.textContent = status.textContent === '처리 중…' ? '' : status.textContent;
        panel.querySelectorAll<HTMLButtonElement>('button').forEach((item) => { item.disabled = false; });
        panel.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input,textarea,select').forEach((item) => { item.disabled = false; });
        action('back').disabled = Boolean(pendingFeedbackId);
        updatePaging();
      }
    }
  };
  const request = async <T>(path: string, body?: unknown, method: 'GET' | 'POST' | 'PATCH' = body === undefined ? 'GET' : 'POST'): Promise<T> => {
    let token: string;
    try { token = await getToken(); }
    catch { throw new WidgetError('호스트 로그인 상태를 확인하고 다시 시도하세요.'); }
    if (destroyed) throw new WidgetError('위젯이 닫혔습니다.');
    if (typeof token !== 'string' || token.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw new WidgetError('피드백 인증을 받을 수 없습니다. 다시 로그인하세요.');
    const response = await fetch(`${baseUrl}${path}`, { method,
      headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : body instanceof Blob ? { 'Content-Type': body.type, 'X-Feedback-Reviewed': 'true' } : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body), credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.any([abort.signal, AbortSignal.timeout(60000)]) });
    if (!response.ok) {
      let code = ''; try { code = (await response.json()).error?.code ?? ''; } catch {}
      throw new WidgetError(response.status === 401 ? '로그인이 만료됐습니다. 호스트에서 다시 로그인하세요.' : response.status === 403 ? '이 프로젝트의 피드백 접근 권한이 없습니다.'
        : response.status === 429 ? '요청이 많습니다. 잠시 후 다시 시도하세요.'
        : code === 'PROJECT_STORAGE_LIMIT' ? '프로젝트 저장량 한도를 초과했습니다. 관리자에게 문의하세요.'
        : code === 'IDEMPOTENCY_CONFLICT' ? '이전 댓글과 다른 재시도 내용입니다. 대화를 새로고침해 확인하세요.'
        : code === 'VERSION_CONFLICT' ? '다른 변경이 먼저 저장됐습니다. 내 피드백을 다시 조회해 주세요.'
        : code === 'ASSET_INTEGRITY' ? '저장 파일 검증에 실패했습니다. 관리자에게 확인해 주세요.' : '요청을 완료하지 못했습니다. 다시 시도하세요.');
    }
    return (await response.json()).data as T;
  };
  let total = 0;
  let limit = 20;
  const updatePaging = () => {
    action('previous').disabled = busy || page <= 1;
    action('next').disabled = busy || page * limit >= total;
    action('discussion-previous').disabled = busy || !discussion || discussion.page <= 1;
    action('discussion-next').disabled = busy || !discussion || discussion.page * discussion.limit >= discussion.total;
    action('notification-previous').disabled = busy || !notifications || notifications.page <= 1;
    action('notification-next').disabled = busy || !notifications || notifications.page * notifications.limit >= notifications.total;
  };
  const renderMentionChoices = () => {
    const datalist = find<HTMLDataListElement>('datalist'), selected = find('.selected-mentions'); datalist.replaceChildren(); selected.replaceChildren();
    for (const [id, name] of participants) {
      if (!commentMentions.includes(id)) { const option = document.createElement('option'); option.value = `${name} (${id.slice(0, 8)})`; datalist.append(option); }
      else {
        const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = `${name} 멘션 제외`;
        remove.addEventListener('click', () => { commentMentions = commentMentions.filter((value) => value !== id); renderMentionChoices(); }, { signal: abort.signal }); selected.append(remove);
      }
    }
  };
  const loadDiscussion = async () => {
    if (!currentFeedback) return;
    const query = discussionPage ? `?page=${discussionPage}` : discussionFocusId ? `?focus_comment_id=${discussionFocusId}` : '';
    discussion = await request<FeedbackDiscussion>(`/feedback/${currentFeedback.id}/comments${query}`);
    if (destroyed) return;
    participants.clear();
    if (currentFeedback.assignee_id && currentFeedback.assignee_name) participants.set(currentFeedback.assignee_id, currentFeedback.assignee_name);
    const conversation = find('.widget-conversation'); conversation.replaceChildren();
    const entries = [...discussion.items.map((comment) => ({ id: comment.id, at: comment.created_at, comment })), ...discussion.events.map((event) => ({ id: event.id, at: event.created_at, event }))]
      .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
    for (const entry of entries) {
      const item = document.createElement('div'), message = document.createElement('p'), time = document.createElement('time');
      time.textContent = new Date(entry.at).toLocaleString();
      if ('event' in entry) { item.className = 'system-event'; message.textContent = feedbackEventLabel(entry.event); }
      else {
        const comment = entry.comment, author = document.createElement('strong');
        item.className = `comment ${comment.author_kind}`; item.dataset.commentId = comment.id; author.textContent = `${comment.author_name} · ${comment.author_kind === 'requester' ? '의뢰자' : '참여자'}`;
        message.textContent = comment.content; item.append(author);
        if (comment.author_kind === 'member') participants.set(comment.author_id, comment.author_name);
        for (const mentioned of comment.mentions) participants.set(mentioned.user_id, mentioned.display_name);
        if (comment.mentions.length) { const mentions = document.createElement('small'); mentions.textContent = `멘션: ${comment.mentions.map((user) => user.display_name).join(', ')}`; item.append(mentions); }
      }
      item.append(message, time); conversation.append(item);
    }
    find('[data-discussion-page]').textContent = `${discussion.page} 페이지 · 공개 댓글 ${discussion.total}개`;
    renderMentionChoices();
    if (discussionFocusId) panel.querySelector<HTMLElement>(`[data-comment-id="${discussionFocusId}"]`)?.scrollIntoView({ block: 'center' });
  };
  const openFeedback = async (id: string, commentId: string | null = null) => {
    const detail = await request<FeedbackRecord>(`/feedback/${encodeURIComponent(id)}`);
    if (destroyed) return;
    const sameFeedback = currentFeedback?.id === detail.id;
    form.hidden = true; preview.hidden = true; mine.hidden = false; find<HTMLElement>('.widget-notifications').hidden = true;
    const article = find('article'); article.hidden = false;
    currentFeedback = detail; discussionPage = undefined; discussionFocusId = commentId;
    if (!sameFeedback) { commentMentions = []; find<HTMLTextAreaElement>('textarea[name=comment-content]').value = ''; find<HTMLInputElement>('input[name=mention-query]').value = ''; }
    article.querySelector('h3')!.textContent = detail.title; article.querySelector('.preview-content')!.textContent = detail.content;
    find('[data-detail-status]').textContent = `상태: ${FEEDBACK_STATUS_LABELS[detail.status]}`;
    find<HTMLElement>('.re-request-box').hidden = !['done', 'hold'].includes(detail.status);
    await loadDiscussion();
  };
  const loadNotifications = async () => {
    const filter = find<HTMLSelectElement>('select[name=notification-filter]').value;
    notifications = await request<NotificationList>(`/notifications?filter=${filter}&page=${notificationPage}`);
    const unread = await request<{ count: number }>('/notifications/unread-count');
    if (destroyed) return;
    form.hidden = true; preview.hidden = true; mine.hidden = true; find<HTMLElement>('.widget-notifications').hidden = false;
    find('[data-unread]').textContent = `미확인 ${unread.count}개`; action('notifications').textContent = `알림 ${unread.count}`;
    find('[data-notification-page]').textContent = `${notifications.page} 페이지 · ${notifications.total}개`;
    const records = find('.notification-records'); records.replaceChildren();
    if (!notifications.items.length) records.textContent = '표시할 알림이 없습니다.';
    for (const notification of notifications.items) {
      const item = document.createElement('button'); item.type = 'button'; item.textContent = `${notification.read_at ? '읽음' : '새 알림'} · ${notification.feedback_title} · ${notification.comment_preview ?? '처리 이력'}`;
      item.addEventListener('click', () => void run(async () => {
        await request(`/notifications/${notification.id}/read`, {}, 'PATCH'); await openFeedback(notification.feedback_id, notification.comment_id);
        const unread = await request<{ count: number }>('/notifications/unread-count');
        if (!destroyed) action('notifications').textContent = `알림 ${unread.count}`;
      }), { signal: abort.signal }); records.append(item);
    }
  };
  const loadMine = () => run(async () => {
    const result = await request<FeedbackListResponse>(`/feedback?${new URLSearchParams({ project_key: projectKey, page: String(page) })}`);
    if (destroyed) return;
    form.hidden = true; preview.hidden = true; mine.hidden = false; find<HTMLElement>('.widget-notifications').hidden = true; find<HTMLElement>('article').hidden = true;
    total = result.total; limit = result.limit;
    find('[data-page]').textContent = `${page} 페이지 · ${total}건`;
    const records = find('.records'); records.replaceChildren();
    if (!result.items.length) records.textContent = '접수된 피드백이 없습니다.';
    for (const record of result.items) {
      const item = document.createElement('button'); item.type = 'button'; item.textContent = record.title;
      item.addEventListener('click', () => void run(() => openFeedback(record.id)), { signal: abort.signal });
      records.append(item);
    }
  });
  button.addEventListener('click', () => {
    if (!panel.hidden) return close();
    panel.hidden = false; button.setAttribute('aria-expanded', 'true'); showLocation();
    (form.hidden ? action('write') : find<HTMLInputElement>('input[name=title]')).focus();
  }, { signal: abort.signal });
  action('close').addEventListener('click', close, { signal: abort.signal });
  panel.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } }, { signal: abort.signal });
  action('write').addEventListener('click', () => { if (pendingFeedbackId) { preview.hidden = false; mine.hidden = true; form.hidden = true; find<HTMLElement>('.widget-notifications').hidden = true; } else write(); }, { signal: abort.signal });
  action('back').addEventListener('click', write, { signal: abort.signal });
  action('mine').addEventListener('click', () => { page = 1; void loadMine(); }, { signal: abort.signal });
  action('notifications').addEventListener('click', () => { notificationPage = 1; void run(loadNotifications); }, { signal: abort.signal });
  action('notification-refresh').addEventListener('click', () => void run(loadNotifications), { signal: abort.signal });
  find<HTMLSelectElement>('select[name=notification-filter]').addEventListener('change', () => { notificationPage = 1; void run(loadNotifications); }, { signal: abort.signal });
  action('notification-read-all').addEventListener('click', () => void run(async () => { await request('/notifications/read-all', {}, 'PATCH'); await loadNotifications(); }), { signal: abort.signal });
  for (const [name, offset] of [['notification-previous', -1], ['notification-next', 1]] as const) action(name).addEventListener('click', () => { notificationPage = (notifications?.page ?? 1) + offset; void run(loadNotifications); }, { signal: abort.signal });
  action('discussion-refresh').addEventListener('click', () => void run(loadDiscussion), { signal: abort.signal });
  for (const [name, offset] of [['discussion-previous', -1], ['discussion-next', 1]] as const) action(name).addEventListener('click', () => {
    discussionPage = (discussion?.page ?? 1) + offset; void run(loadDiscussion);
  }, { signal: abort.signal });
  find<HTMLTextAreaElement>('textarea[name=comment-content]').addEventListener('input', (event) => {
    const match = /@([^\s@]*)$/.exec((event.target as HTMLTextAreaElement).value); if (match) find<HTMLInputElement>('input[name=mention-query]').value = match[1];
  }, { signal: abort.signal });
  action('mention').addEventListener('click', () => {
    const query = find<HTMLInputElement>('input[name=mention-query]'), match = [...participants].find(([id, name]) => `${name} (${id.slice(0, 8)})` === query.value);
    if (!match) return showError('공개 참여자 목록에서 멘션 대상을 선택해 주세요.');
    commentMentions = [...new Set([...commentMentions, match[0]])];
    const textarea = find<HTMLTextAreaElement>('textarea[name=comment-content]'); textarea.value = `${textarea.value.replace(/@([^\s@]*)$/, '').trimEnd()} @${match[1]} `;
    query.value = ''; renderMentionChoices();
  }, { signal: abort.signal });
  action('comment').addEventListener('click', () => void run(async () => {
    const textarea = find<HTMLTextAreaElement>('textarea[name=comment-content]');
    if (!currentFeedback || !textarea.reportValidity() || !textarea.value.trim()) return;
    const body = JSON.stringify({ feedback_id: currentFeedback.id, content: textarea.value, mentioned_user_ids: [...commentMentions].sort() });
    if (pendingComment?.body !== body) pendingComment = { body, key: crypto.randomUUID() };
    try { await request(`/feedback/${currentFeedback.id}/comments`, { content: textarea.value, visibility: 'public', mentioned_user_ids: commentMentions, client_submission_id: pendingComment.key }); }
    catch (error) { status.textContent = '같은 내용으로 다시 등록하면 기존 댓글을 확인합니다.'; throw error; }
    pendingComment = null;
    if (destroyed) return;
    textarea.value = ''; commentMentions = []; find<HTMLInputElement>('input[name=mention-query]').value = ''; discussionPage = undefined;
    status.textContent = '공개 댓글이 등록됐습니다.'; await loadDiscussion();
  }), { signal: abort.signal });
  action('re-request').addEventListener('click', () => void run(async () => {
    if (!currentFeedback) return;
    const textarea = find<HTMLTextAreaElement>('textarea[name=re-request-content]'), id = currentFeedback.id;
    await request(`/feedback/${id}/re-request`, { expected_version: currentFeedback.version, content: textarea.value });
    if (destroyed) return;
    textarea.value = ''; status.textContent = '재요청이 접수됐습니다.'; await openFeedback(id);
  }), { signal: abort.signal });
  action('clear-capture').addEventListener('click', clearCapture, { signal: abort.signal });
  action('capture').addEventListener('click', () => void run(async () => { try { setCapture(prepareScreen(target)); } catch { throw new WidgetError('화면 수집에 실패했습니다. 직접 이미지를 첨부해 주세요.'); } }), { signal: abort.signal });
  find<HTMLInputElement>('input[name=image]').addEventListener('change', (event) => void run(async () => {
    const file = (event.target as HTMLInputElement).files?.[0]; if (!file) return;
    try { setCapture(await prepareImage(file)); } catch { throw new WidgetError('이미지 형식·크기 또는 변환을 확인해 주세요.'); }
  }), { signal: abort.signal });
  action('pick').addEventListener('click', () => {
    stopPicking(); panel.hidden = true; status.textContent = '문제 요소를 클릭하세요. ESC로 취소합니다.';
    const stop = () => { document.removeEventListener('click', pick, true); document.removeEventListener('keydown', escape, true); panel.hidden = false; action('capture').focus(); };
    const pick = (event: MouseEvent) => {
      event.preventDefault(); event.stopPropagation(); const element = event.target instanceof Element ? event.target : null;
      if (!element || element.closest('feedback-hub-root')) return;
      stop();
      if (element.closest('[data-feedback-private],[contenteditable],input,textarea,select,iframe')) return showError('민감 영역은 문제 요소로 선택할 수 없습니다.');
      const rect = element.getBoundingClientRect(), siblings = element.parentElement ? [...element.parentElement.children].filter((item) => item.tagName === element.tagName) : [element];
      target = { selector_hint: `${element.tagName.toLowerCase()}:nth-of-type(${siblings.indexOf(element) + 1})`, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } };
      find('[data-capture-note]').textContent = '선택한 영역이 준비됐습니다. 현재 화면 준비를 눌러 미리보기를 확인하세요.'; status.textContent = '';
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); stop(); status.textContent = ''; } };
    stopPicking = stop; document.addEventListener('click', pick, { capture: true, signal: abort.signal }); document.addEventListener('keydown', escape, { capture: true, signal: abort.signal });
  }, { signal: abort.signal });
  for (const [name, change] of [['previous', -1], ['next', 1]] as const) action(name).addEventListener('click', () => { page += change; void loadMine(); }, { signal: abort.signal });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy || !form.reportValidity()) return;
    const fields = new FormData(form);
    const kind = String(fields.get('kind')) as FeedbackCreateRequest['kind'];
    const title = String(fields.get('title') ?? '').trim();
    const content = String(fields.get('content') ?? '');
    if (!FEEDBACK_KINDS.includes(kind) || !title || !content.trim()) return showError('유형·제목·내용을 확인해 주세요.');
    if (capture && !find<HTMLInputElement>('input[name=reviewed]').checked) return showError('이미지와 DOM의 마스킹을 최종 확인해 주세요.');
    void run(async () => {
    evidence = capture ? { image: await canvasPng(capture.canvas), dom: find<HTMLInputElement>('input[name=include-dom]').checked ? capture.dom : undefined, target: capture.target, partial: capture.partial } : null;
    const draft = { project_key: projectKey, kind, title, content, context: { path: location.pathname,
      screen_id: context.screenId, app_version: context.appVersion,
      viewport: { width: innerWidth, height: innerHeight }, scroll: { x: Math.round(scrollX), y: Math.round(scrollY) } } };
    const serialized = JSON.stringify(draft);
    if (previousPayload && previousPayload !== serialized) submissionId = crypto.randomUUID();
    previousPayload = serialized; prepared = { ...draft, client_submission_id: submissionId };
    form.hidden = true; mine.hidden = true; preview.hidden = false; alert.hidden = true;
    preview.querySelector('h3')!.textContent = title;
    find('[data-kind]').textContent = find<HTMLSelectElement>('select[name=kind]').selectedOptions[0].textContent;
    preview.querySelector('.preview-content')!.textContent = content;
    find('[data-context]').textContent = `문제 위치: ${draft.context.path}${context.screenId ? ` · ${context.screenId}` : ''}`;
    action('send').focus();
    if (capture) { capture.canvas.style.pointerEvents = 'none'; find('[data-preview-canvas]').replaceChildren(capture.canvas); }
    });
  }, { signal: abort.signal });
  action('send').addEventListener('click', () => void run(async () => {
    if (!prepared) return;
    if (!pendingFeedbackId) pendingFeedbackId = (await request<FeedbackRecord>('/feedback', prepared)).id;
    if (destroyed) return;
    if (evidence) {
      try {
        if (!uploadedImageId) uploadedImageId = (await request<{ id: string }>(`/feedback/${pendingFeedbackId}/assets?filename=capture.png`, evidence.image)).id;
        await request(`/feedback/${pendingFeedbackId}/snapshots`, { dom: evidence.dom, image_asset_id: uploadedImageId, target: evidence.target, reviewed: true, capture_status: evidence.partial ? 'partial' : 'captured' });
      } catch (error) { status.textContent = '피드백은 접수됐지만 화면 자료 전송은 미완료입니다. 다시 전송하면 미완료 자료만 재시도합니다.'; throw error; }
    }
    if (destroyed) return;
    prepared = null; pendingFeedbackId = null; previousPayload = ''; submissionId = crypto.randomUUID(); form.reset(); clearCapture(); write();
    status.textContent = '피드백이 접수됐습니다.';
  }), { signal: abort.signal });
  shadow.append(style, button, panel);
  document.body.append(host);

  const controller: FeedbackWidgetController = {
    updateContext(next) {
      context = { ...context, ...next };
      if (!destroyed) { showLocation(); if (!busy && !pendingFeedbackId) { clearCapture(); if (!preview.hidden) write(); } }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true; stopPicking(); abort.abort(); form.reset(); form.replaceChildren(); preview.replaceChildren(); mine.replaceChildren(); panel.replaceChildren(); shadow.replaceChildren(); host.remove();
      prepared = null; capture = null; evidence = null; currentFeedback = null; discussion = null; notifications = null; previousPayload = ''; commentMentions = []; participants.clear();
      if (activeWidget === controller) activeWidget = null;
    }
  };
  activeWidget = controller;
  return controller;
}

class WidgetError extends Error {}

export { initFeedbackWidget as init };


