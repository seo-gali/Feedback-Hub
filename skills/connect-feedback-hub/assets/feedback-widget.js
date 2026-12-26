const source = new URL('./__SDK_FILE__', import.meta.url).href;
const integrity = '__SDK_INTEGRITY__';
let loading = null, controller = null, context = {}, turn = 0;

const load = () => loading ??= new Promise((resolve, reject) => {
  const script = document.createElement('script');
  Object.assign(script, { src: source, integrity, crossOrigin: 'anonymous', onload: resolve, onerror: () => { script.remove(); loading = null; reject(new Error('SDK')); } });
  document.head.append(script);
});

async function readToken() {
  const response = await fetch('/api/feedback-token', { cache: 'no-store', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error(`token ${response.status}`);
  return response.json();
}

export async function startFeedback(initial = {}) {
  stopFeedback();
  context = initial;
  const current = ++turn;
  try {
    const { project_key: projectKey } = await readToken();
    await load();
    if (current !== turn) return false;
    controller = window.FeedbackHub.initFeedbackWidget({ apiBaseUrl: '/feedback-api/v1', projectKey, getToken: async () => (await readToken()).token, ...context });
    return true;
  } catch (error) {
    console.warn(`피드백 도구를 시작하지 못했습니다. ${error.message}`);
    return false;
  }
}

export function updateFeedback(next) {
  if (Object.entries(next).every(([name, value]) => context[name] === value)) return;
  context = { ...context, ...next };
  controller?.updateContext(next);
}

export function stopFeedback() {
  turn++;
  controller?.destroy();
  controller = null;
}
