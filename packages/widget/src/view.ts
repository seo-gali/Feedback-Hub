import { FEEDBACK_KINDS, FEEDBACK_KIND_LABELS } from '@feedback-hub/contracts';

const icon = (path: string) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const back = icon('<path d="m14 6-6 6 6 6"/>');
const pager = (name: string, label: string) => `<div class="pager"><span data-${name}-page></span>
  <button type="button" class="icon" data-action="${name}-previous" aria-label="이전 ${label}">${back}</button>
  <button type="button" class="icon" data-action="${name}-next" aria-label="다음 ${label}">${icon('<path d="m10 6 6 6-6 6"/>')}</button></div>`;

export const styles = `
  :host{--accent:#0066cc;--ink:#1d1d1f;--muted:#68686d;--line:#e3e3e8;--soft:#f5f5f7;--ease:cubic-bezier(.2,.8,.2,1);font:14px/1.5 'Pretendard Variable',Pretendard,system-ui,sans-serif;color:var(--ink);font-variant-numeric:tabular-nums;word-break:keep-all;overflow-wrap:anywhere}
  *{box-sizing:border-box}[hidden]{display:none!important}h2,h3,h4,p{margin:0}h2{font-size:17px}h3{font-size:16px}h4{font-size:14px}svg{flex:none}
  button,input,textarea{font:inherit;color:inherit}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  button{cursor:pointer;border:0;border-radius:10px;background:var(--soft);padding:9px 14px;font-weight:600;transition:transform .15s var(--ease),background .15s,color .15s,opacity .15s}
  button:hover{background:#e8e8ed}button:active{transform:scale(.96)}button:disabled{opacity:.4;cursor:default;transform:none}
  button.primary{background:var(--accent);color:#fff}button.primary:hover{background:#0058b0}button.icon{display:grid;place-items:center;width:36px;height:36px;padding:0;background:transparent;color:var(--muted)}button.icon:hover{background:var(--soft)}
  input:not([type=checkbox],[type=radio],[type=file]),textarea{width:100%;min-width:0;padding:10px 12px;border:1px solid #8e8e93;border-radius:10px;background:#fff;transition:border-color .15s,box-shadow .15s}
  :is(input,textarea):focus{outline:0;border-color:var(--accent);box-shadow:0 0 0 3px #0066cc33}textarea{display:block;resize:none;field-sizing:content;min-height:84px;max-height:220px}
  label{display:grid;gap:6px;font-size:13px;font-weight:600}
  .launcher{position:fixed;z-index:2147483000;right:16px;bottom:calc(16px + var(--feedback-offset,0px));display:flex;align-items:center;gap:8px;height:44px;padding:0 18px;border-radius:22px;background:var(--accent);color:#fff;box-shadow:0 6px 20px #0003}.launcher:hover{background:#0058b0}
  .launcher svg{transition:transform .2s var(--ease)}.launcher[aria-expanded=true] svg{transform:rotate(45deg)}
  .panel{position:fixed;z-index:2147483001;right:16px;bottom:calc(72px + var(--feedback-offset,0px));display:flex;flex-direction:column;width:min(400px,calc(100vw - 32px));max-height:min(720px,calc(100dvh - 88px - var(--feedback-offset,0px)));background:#fff;border-radius:20px;box-shadow:0 12px 48px #0000002e,0 0 0 1px #0000000f;overflow:hidden;overflow-wrap:anywhere;transform-origin:calc(100% - 48px) 100%;opacity:1;transition:opacity .2s,transform .2s var(--ease),display .2s allow-discrete}
  .panel[hidden]{opacity:0;transform:translateY(8px);transition-duration:.15s}@starting-style{.panel{opacity:0;transform:translateY(12px) scale(.96)}}
  .top{position:relative;flex:none;border-bottom:1px solid var(--line);padding:12px 12px 0 20px}.top>div{display:flex;align-items:center;justify-content:space-between}
  .tabs{gap:20px;justify-content:flex-start!important}.tabs button{padding:10px 0;border-radius:0;background:none;color:var(--muted);box-shadow:inset 0 0 0 var(--accent);white-space:nowrap}.tabs button:active{transform:none;color:var(--ink)}.tabs button[aria-current=true]{color:var(--ink);box-shadow:inset 0 -2px 0 var(--accent)}
  .badge{display:inline-grid;place-items:center;min-width:18px;height:18px;margin-left:5px;padding:0 5px;border-radius:9px;background:#c9252d;color:#fff;font-size:11px}
  .progress{position:absolute;left:0;right:0;bottom:-1px;height:2px;overflow:hidden;opacity:0;transition:opacity .15s .15s}.panel[aria-busy=true] .progress{opacity:1}.progress::after{content:"";display:block;width:40%;height:100%;background:var(--accent);animation:slide 1s infinite ease-in-out}@keyframes slide{from{transform:translateX(-100%)}to{transform:translateX(250%)}}
  .body{overflow:auto;overscroll-behavior:contain;padding:18px 20px 20px;scrollbar-width:thin}.body>*,article,form,.composer{display:grid;gap:16px;min-width:0}.body>:not([hidden]),article:not([hidden]){animation:enter .2s var(--ease)}@keyframes enter{from{opacity:0;transform:translateY(6px)}}
  [role=alert]{color:#b3141c;background:#fdf0f0;border-radius:10px;padding:10px 12px;margin-bottom:14px}[role=status]:not(:empty){color:var(--muted);font-size:13px}.body>[role=status]:not(:empty){margin-bottom:14px}
  .kinds{display:grid;grid-template-columns:repeat(4,1fr);border:0;margin:0;padding:3px;background:var(--soft);border-radius:12px}.kinds legend,.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .kinds label{position:relative;display:block;padding:7px 0;text-align:center;border-radius:9px;cursor:pointer;color:var(--muted);transition:background .2s,color .2s,box-shadow .2s;white-space:nowrap}.kinds input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}.kinds label:has(:checked){background:#fff;color:var(--ink);box-shadow:0 1px 4px #0002}.kinds label:has(:focus-visible){outline:2px solid var(--accent)}
  .sources{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.sources>*{position:relative;display:grid;justify-items:center;gap:4px;padding:12px 4px;border-radius:12px;background:var(--soft);font-size:13px;font-weight:600;cursor:pointer;transition:transform .15s var(--ease),background .15s}.sources>:hover{background:#e8e8ed}.sources>:active{transform:scale(.96)}.sources input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;font-size:0}.sources label:has(:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
  .evidence{display:grid;gap:12px;animation:enter .2s var(--ease)}.mask-editor{display:grid;gap:10px}.mask-editor canvas{border:1px solid var(--line)}.mask-editor details[open]{display:grid;gap:10px}.mask-editor[inert] details{display:none}summary{cursor:pointer;font-size:13px;color:var(--muted)}
  .check{display:flex;align-items:start;gap:9px;font-weight:500}.check input{width:18px;height:18px;margin:1px 0 0;accent-color:var(--accent);flex:none}pre{max-height:160px;margin:8px 0 0;padding:10px;border-radius:8px;overflow:auto;white-space:pre-wrap;background:var(--soft);font-size:11px}
  .muted,.records small,time{color:var(--muted);font-size:12px;font-weight:400}.preview-content{white-space:pre-wrap}.actions{display:flex;gap:8px;justify-content:flex-end}.actions .primary,form>.primary{flex:1}form>.primary{position:sticky;bottom:0;z-index:1;box-shadow:0 8px 0 12px #fff}.selected-mentions:empty{display:none}
  .records{display:grid;gap:8px;color:var(--muted)}.records button{display:grid;gap:4px;width:100%;padding:13px 14px;text-align:left;color:var(--ink);border-radius:12px}.records .row{display:flex;justify-content:space-between;align-items:center;gap:8px}
  .chip{flex:none;padding:2px 9px;border-radius:10px;background:#e6e6eb;font-size:12px;font-weight:600;white-space:nowrap}.chip[data-state=progress]{background:#e1effc;color:#00508f}.chip[data-state=done]{background:#e0f3e8;color:#14613a}.chip[data-state=review]{background:#fbf0d9;color:#754c00}.chip:is([data-state=hold],[data-state=re_requested]){background:#fde8e8;color:#a3161d}
  .unread::before{content:"";display:inline-block;width:7px;height:7px;margin-right:7px;border-radius:50%;background:var(--accent);vertical-align:2px}
  .pager{display:flex;align-items:center}.pager span{margin-right:auto;color:var(--muted);font-size:13px}.heading{display:flex;align-items:center;gap:6px;margin-left:-10px}.heading h3{flex:1;min-width:0}
  .segmented{position:relative;display:grid;grid-template-columns:repeat(3,1fr);padding:3px;border-radius:12px;background:var(--soft)}.segmented button{position:relative;padding:6px 0;background:none;color:var(--muted)}.segmented button[aria-pressed=true]{color:var(--ink)}.segmented::before{content:"";position:absolute;inset:3px auto 3px 3px;width:calc((100% - 6px)/3);border-radius:9px;background:#fff;box-shadow:0 1px 4px #0002;transform:translateX(calc(var(--index,0)*100%));transition:transform .2s var(--ease)}
  .widget-conversation{display:grid;gap:10px}.comment{display:grid;gap:2px;max-width:86%;padding:10px 13px;border-radius:16px;background:#e1effc;justify-self:end;border-bottom-right-radius:5px}.comment.requester{justify-self:start;background:var(--soft);border-radius:16px 16px 16px 5px}.comment p{white-space:pre-wrap}.comment strong{font-size:12px}.comment.focused{outline:2px solid var(--accent)}.system-event{justify-self:center;text-align:center;font-size:12px;color:var(--muted)}
  .mention-field{position:relative}.mention-options{position:absolute;z-index:1;left:0;right:0;bottom:calc(100% + 6px);max-height:180px;overflow:auto;margin:0;padding:5px;list-style:none;border-radius:12px;background:#fff;box-shadow:0 8px 28px #0003,0 0 0 1px #0000000f;animation:enter .15s var(--ease)}.mention-options li{padding:8px 10px;border-radius:8px;cursor:pointer}.mention-options [aria-selected=true]{background:var(--accent);color:#fff}.selected-mentions{color:var(--accent);font-size:12px}
  .pick-outline{position:fixed;z-index:2147483002;left:0;top:0;pointer-events:none;border-radius:6px;background:#0066cc1f;box-shadow:0 0 0 2px var(--accent);transition:transform .12s var(--ease),width .12s var(--ease),height .12s var(--ease)}.pick-outline[data-blocked]{background:#c9252d1f;box-shadow:0 0 0 2px #c9252d}.pick-hint{position:fixed;z-index:2147483002;top:16px;left:50%;translate:-50%;width:max-content;max-width:calc(100vw - 32px);padding:10px 18px;border-radius:20px;background:#1d1d1f;color:#fff!important;pointer-events:none;animation:enter .2s var(--ease)}
  @media(max-width:480px){.panel{right:8px;width:calc(100vw - 16px)}}
  @media(prefers-reduced-motion:reduce){*,::before,::after{animation-duration:.01ms!important;transition-duration:.01ms!important}}
`;

export const launcher = `${icon('<path d="M12 5v14M5 12h14"/>')}<span>피드백</span>`;

export const markup = `
  <div class="top"><div><h2>피드백</h2><button type="button" class="icon" data-action="close" aria-label="닫기">${icon('<path d="m6 6 12 12M18 6 6 18"/>')}</button></div>
    <div class="tabs"><button type="button" data-action="write" aria-current="true">작성</button><button type="button" data-action="mine">내 피드백</button><button type="button" data-action="notifications">알림<span class="badge" hidden></span></button></div>
    <div class="progress"></div></div>
  <div class="body"><p role="alert" hidden></p><p role="status" aria-live="polite"></p>
    <form>
      <fieldset class="kinds"><legend>유형</legend>${FEEDBACK_KINDS.map((kind, index) => `<label><input type="radio" name="kind" value="${kind}"${index ? '' : ' checked'}>${FEEDBACK_KIND_LABELS[kind]}</label>`).join('')}</fieldset>
      <label>제목<input name="title" maxlength="160" required></label>
      <label>내용<textarea name="content" maxlength="10000" required></textarea></label>
      <div class="sources" role="group" aria-label="화면 자료">
        <button type="button" data-action="capture">${icon('<rect x="3" y="5" width="18" height="14" rx="2"/>')}전체 화면</button>
        <button type="button" data-action="pick">${icon('<path d="M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M4 15v3a2 2 0 0 0 2 2h3M12 12l8 3-3.5 1.5L15 20z"/>')}영역 선택</button>
        <label>${icon('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m4 18 5-5 3 3 4-4 5 5"/>')}이미지 첨부<input type="file" name="image" accept="image/png,image/jpeg,image/webp"></label>
      </div>
      <div class="evidence" hidden>
        <div data-canvas></div><p class="muted" data-capture-note></p>
        <div data-structure><label class="check"><input type="checkbox" name="include-dom" checked>화면 구조 자료 포함</label>
          <details><summary>화면 구조 자료 보기</summary><pre data-dom tabindex="0"></pre></details></div>
        <label class="check"><input type="checkbox" name="reviewed">민감정보를 모두 가렸습니다.</label>
        <button type="button" data-action="clear-capture">자료 제외</button>
      </div>
      <button type="submit" class="primary">미리보기</button>
    </form>
    <section class="preview" aria-label="미리보기" hidden><p class="muted"><span data-kind></span> · <span data-context></span></p><h3></h3><p class="preview-content"></p><div data-preview-canvas></div>
      <div class="actions"><button type="button" data-action="back">수정</button><button type="button" class="primary" data-action="send">피드백 전송</button></div>
    </section>
    <section class="mine" aria-label="내 피드백" hidden><div class="records"></div>${pager('list', '목록')}</section>
    <article hidden>
      <div class="heading"><button type="button" class="icon" data-action="list" aria-label="목록으로">${back}</button><h3 tabindex="-1"></h3><span class="chip" data-detail-status></span></div>
      <p class="preview-content"></p>
      <div class="widget-conversation" role="log" aria-label="공개 대화"></div>
      ${pager('discussion', '대화')}
      <section class="composer re-request-box" hidden><label>남아 있는 문제 (선택)<textarea name="re-request-content" maxlength="5000"></textarea></label><button type="button" data-action="re-request">재요청</button></section>
      <div class="composer"><div class="mention-field"><label>공개 댓글<textarea name="comment-content" maxlength="5000" required aria-autocomplete="list"></textarea></label><ul class="mention-options" id="mention-options" role="listbox" aria-label="멘션 대상" hidden></ul></div>
        <p class="selected-mentions" role="status"></p><button type="button" class="primary" data-action="comment">댓글 등록</button></div>
    </article>
    <section class="widget-notifications" aria-label="알림" hidden>
      <div class="segmented" role="group" aria-label="알림 조건"><button type="button" data-filter="all" aria-pressed="true">전체</button><button type="button" data-filter="mentions" aria-pressed="false">멘션</button><button type="button" data-filter="unread" aria-pressed="false">안 읽음</button></div>
      <div class="notification-records records"></div>${pager('notification', '알림')}
      <button type="button" data-action="notification-read-all">모두 읽음</button>
    </section>
  </div>`;
