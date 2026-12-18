const { format, apiBaseUrl, projectKey, token } = window.widgetConfig;
delete window.widgetConfig;
window.widgetInit = format === 'iife' ? window.FeedbackHub.init : (await import('/__widget-test/sdk.es.js')).initFeedbackWidget;
window.tokenCalls = 0;
window.tokenMode = 'ok';
window.mountWidget = () => {
  window.controller = window.widgetInit({ apiBaseUrl, projectKey, screenId: 'initial', appVersion: 'test-1', getToken: async () => {
    window.tokenCalls++;
    if (window.tokenMode === 'failed') throw new Error('test-only-error-detail');
    if (window.tokenMode === 'pending') await new Promise((resolve) => { window.releaseToken = resolve; });
    return token;
  } });
};
