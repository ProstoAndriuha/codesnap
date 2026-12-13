export function evaluateContent(window, source) {
  const { runtime, storage } = window.chrome;
  const sendMessage = runtime.sendMessage?.bind(runtime);
  const addListener = runtime.onMessage.addListener.bind(runtime.onMessage);
  runtime.onMessage.addListener = listener => {
    addListener(listener);
    storage.onChanged?.addListener((changes, area) => {
      listener({ type: 'CONTENT_SETTINGS_CHANGED', changes, area }, { id: runtime.id });
    });
  };
  runtime.sendMessage = async request => {
    if (request.type === 'GET_CONTENT_SETTINGS') return storage.local.get([
      'autoWatch', 'detailedPopup', 'showWithdrawalDetails', 'totpTimeOffsetSeconds', 'totpEnabled',
      'totpSiteHints', 'mutedOrigins', 'siteRulesMode', 'siteRules', 'phishingTrustedOrigins', 'customFieldSelectors', 'localWebmailEnabled'
    ]);
    if (request.type === 'MUTE_CONTENT_ORIGIN') {
      const { mutedOrigins = [], siteRules = [], siteRulesMode = 'blocklist' } = await storage.local.get(['mutedOrigins', 'siteRules', 'siteRulesMode']);
      const host = window.location.hostname.toLowerCase();
      const mode = siteRulesMode === 'allowlist' ? 'allowlist' : 'blocklist';
      let nextMuted = Array.isArray(mutedOrigins) ? mutedOrigins : [];
      let nextRules = Array.isArray(siteRules) ? siteRules : [];
      if (mode === 'allowlist') nextRules = nextRules.filter(r => r !== host);
      else {
        nextMuted = [...new Set([...nextMuted, window.location.origin])];
        nextRules = [...new Set([...nextRules, host])];
      }
      await storage.local.set({ mutedOrigins: nextMuted, siteRules: nextRules, siteRulesMode: mode });
      return { status: 'ok', siteRules: nextRules, mode };
    }
    if (request.type === 'SAVE_CONTENT_FIELD') {
      const { customFieldSelectors = {} } = await storage.local.get('customFieldSelectors');
      await storage.local.set({ customFieldSelectors: {
        ...customFieldSelectors, [window.location.origin]: request.descriptor
      } });
      return { status: 'ok' };
    }
    return sendMessage?.(request);
  };
  // Unit tests inspect internal controls. Browser smoke tests use real closed roots.
  const attachShadow = window.Element.prototype.attachShadow;
  window.Element.prototype.attachShadow = function (options) {
    return attachShadow.call(this, { ...options, mode: 'open' });
  };
  window.eval(source);
}

export function inlineChip(document) {
  return document.getElementById('codesnap-inline-chip')?.shadowRoot?.querySelector('button') ?? null;
}

export function importBackground(specifier) {
  chrome.storage.local.setAccessLevel ??= async () => {};
  chrome.storage.onChanged ??= { addListener() {} };
  return import(specifier);
}
