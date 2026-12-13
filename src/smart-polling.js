// Smart Polling: adaptive, fail-open cadence for background mail checks.
//
// Pure and deterministic (every function takes an explicit `now`) so the
// state machine can be unit tested without Chrome APIs. The background
// worker owns one instance, feeds it signals from content scripts, the
// popup, the hotkey and tab events, and asks it which tier applies.
//
// Guiding rule: FAIL OPEN. Whenever verification intent is plausible, or
// whenever we simply do not know, the tier is "fast". Slow/idle tiers are
// only reached from positive evidence that no verification flow is active
// (a content script explicitly reported "no field" on a non-auth URL).
// See docs/smart-polling.md for the full design.

export const MANUAL_BOOST_MS = 120_000;
export const RECENT_SUBMIT_MS = 120_000;
export const UNKNOWN_TAB_MS = 120_000;
export const FAST_INTERVAL_MS = 3_000;
export const SLOW_INTERVAL_MS = 60_000;
export const IDLE_INTERVAL_MS = 300_000;

// Kinds that can wake the poller immediately (no waiting for a timer tick).
// applyPollSignal() computes the *actual* wake for a given state; this set
// is the vocabulary of potentially-waking kinds.
export const WAKE_KINDS = new Set([
  'field_detected',
  'link_prompt_detected',
  'popup_opened',
  'hotkey',
  'recent_submit',
  'tab_activated',
  'navigation'
]);

const AUTH_URL_RE = /(?:^|[\/_-])(?:login|log-?in|sign-?in|signup|sign-?up|register|verify|verification|confirm(?:ation)?|check-?email|magic(?:-?link)?|reset|forgot(?:-?password)?|two-?factor|2fa|mfa|totp|otp|auth(?:entication)?)(?:$|[\s\/_?&#.\-])/i;

export function isAuthLikeUrl(url) {
  if (!url || typeof url !== 'string') return false;
  let parsed;
  try { parsed = new URL(url); } catch { return false; }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  return AUTH_URL_RE.test(`${parsed.pathname} ${parsed.search}`.toLowerCase());
}

export function isWakeSignal(signal) {
  const kind = typeof signal === 'string' ? signal : signal?.kind;
  return WAKE_KINDS.has(kind);
}

export function createSmartPollingState() {
  return {
    manualBoostUntil: 0,
    popupOpen: false,
    popupOpenedAt: 0,
    lastHotkeyAt: 0,
    // tabId -> {tabId, url, origin, detected, unknown, fieldType, channel, kind, updatedAt, navigatedAt}
    tabs: new Map(),
    // origin (or `tab:<id>` fallback) -> {at, url, tabId}
    recentSubmits: new Map(),
    lastPollAt: 0,
    lastWakeAt: 0
  };
}

function tabValues(state) {
  if (!state || typeof state !== 'object') return [];
  if (state.tabs instanceof Map) return [...state.tabs.values()];
  return Object.values(state.tabs ?? {});
}

function submitValues(state) {
  if (!state?.recentSubmits) return [];
  if (state.recentSubmits instanceof Map) return [...state.recentSubmits.values()];
  return Object.values(state.recentSubmits);
}

function submitAt(entry) {
  if (typeof entry === 'number') return entry;
  return Number.isFinite(entry?.at) ? entry.at : 0;
}

function upsertTab(state, signal, now, patch) {
  const tabId = signal.tabId;
  if (!Number.isInteger(tabId)) return null;
  const prev = state.tabs.get(tabId) ?? {
    tabId, url: null, origin: null, detected: false, unknown: false,
    fieldType: null, channel: null, kind: null, updatedAt: 0, navigatedAt: 0
  };
  const url = signal.url ?? prev.url ?? null;
  const navigatedAt = url && prev.url && url !== prev.url ? now : (prev.navigatedAt || (url && !prev.url ? now : 0));
  const next = {
    ...prev,
    ...patch,
    tabId,
    url,
    origin: signal.origin ?? prev.origin ?? null,
    updatedAt: now,
    navigatedAt
  };
  state.tabs.set(tabId, next);
  return next;
}

function isEmailVerificationTab(tab) {
  if (!tab?.detected) return false;
  if (tab.fieldType === 'link-prompt' || tab.kind === 'link_prompt_detected') return 'link';
  // Authenticator / SMS fields are real OTP fields, but they never need an
  // email poll (search() answers "not_email" for them), so they must not
  // pin the mail poller in the fast tier.
  if (tab.channel === 'authenticator' || tab.channel === 'sms') return false;
  return 'field';
}

export function evaluatePolling(state, now = Date.now()) {
  if (!state || typeof state !== 'object') {
    return { tier: 'fast', intervalMs: FAST_INTERVAL_MS, reasons: ['unknown_state_fail_open'] };
  }
  const reasons = [];
  if (state.popupOpen) reasons.push('popup_open');
  if (Number.isFinite(state.manualBoostUntil) && now < state.manualBoostUntil) reasons.push('manual_boost');

  const tabs = tabValues(state);
  let hasUnknownTab = false;
  let hasAuthUrl = false;
  let hasRecentAuthNavigation = false;
  for (const tab of tabs) {
    if (!tab) continue;
    // An unknown tab (activated, but its content script has not reported
    // yet) fails open for a bounded window only, so a tab that will never
    // report (for example a browser-internal page) cannot pin fast tier.
    if (tab.unknown && now - (tab.updatedAt || 0) <= UNKNOWN_TAB_MS) hasUnknownTab = true;
    const kind = isEmailVerificationTab(tab);
    if (kind === 'field' && !reasons.includes('otp_field')) reasons.push('otp_field');
    if (kind === 'link' && !reasons.includes('link_prompt')) reasons.push('link_prompt');
    if (tab.url && isAuthLikeUrl(tab.url)) {
      hasAuthUrl = true;
      if (tab.navigatedAt && now - tab.navigatedAt <= RECENT_SUBMIT_MS) hasRecentAuthNavigation = true;
    }
  }
  const hasRecentSubmit = submitValues(state).some(entry => {
    const at = submitAt(entry);
    return at > 0 && now - at <= RECENT_SUBMIT_MS;
  });
  if (hasRecentSubmit) reasons.push('recent_submit');
  if (hasRecentAuthNavigation) reasons.push('auth_navigation');

  if (reasons.length) return { tier: 'fast', intervalMs: FAST_INTERVAL_MS, reasons };
  if (hasUnknownTab) return { tier: 'fast', intervalMs: FAST_INTERVAL_MS, reasons: ['unknown_tab_fail_open'] };
  // No knowledge at all (worker just started, no signal received yet):
  // fail open instead of silently never polling.
  if (!tabs.length) return { tier: 'fast', intervalMs: FAST_INTERVAL_MS, reasons: ['no_signals_fail_open'] };
  // A known auth-like page with no detected field yet: delayed inputs,
  // SPA screens and missed magic-link text are plausible here, so keep a
  // slow-but-regular cadence rather than going idle.
  if (hasAuthUrl) return { tier: 'slow', intervalMs: SLOW_INTERVAL_MS, reasons: ['auth_like_url'] };
  return { tier: 'idle', intervalMs: IDLE_INTERVAL_MS, reasons: ['idle_no_signals'] };
}

export function applyPollSignal(state, signal = {}, now = Date.now()) {
  if (!state || typeof state !== 'object') {
    return { tier: 'fast', intervalMs: FAST_INTERVAL_MS, reasons: ['unknown_state_fail_open'], wake: false, kind: signal?.kind ?? null };
  }
  const kind = signal?.kind ?? null;
  let wake = false;
  switch (kind) {
    case 'popup_opened':
      state.popupOpen = true;
      state.popupOpenedAt = now;
      state.manualBoostUntil = Math.max(state.manualBoostUntil || 0, now + MANUAL_BOOST_MS);
      wake = true;
      break;
    case 'popup_closed':
      // The manual boost deliberately survives closing: the user may be
      // mid-flow on the page the popup was opened over.
      state.popupOpen = false;
      break;
    case 'hotkey':
      state.lastHotkeyAt = now;
      state.manualBoostUntil = Math.max(state.manualBoostUntil || 0, now + MANUAL_BOOST_MS);
      wake = true;
      break;
    case 'recent_submit': {
      const key = signal.origin || (Number.isInteger(signal.tabId) ? `tab:${signal.tabId}` : null);
      if (key) state.recentSubmits.set(key, { at: now, url: signal.url ?? null, tabId: signal.tabId ?? null });
      if (Number.isInteger(signal.tabId)) {
        upsertTab(state, signal, now, { unknown: false });
      }
      wake = true;
      break;
    }
    case 'field_detected':
    case 'link_prompt_detected':
      upsertTab(state, signal, now, {
        detected: true,
        unknown: false,
        fieldType: signal.fieldType ?? (kind === 'link_prompt_detected' ? 'link-prompt' : null),
        channel: signal.channel ?? null,
        kind
      });
      wake = true;
      break;
    case 'no_field':
      upsertTab(state, signal, now, { detected: false, unknown: false, fieldType: null, channel: null, kind });
      break;
    case 'unknown':
      if (Number.isInteger(signal.tabId)) upsertTab(state, signal, now, { unknown: true });
      break;
    case 'tab_activated': {
      const prev = Number.isInteger(signal.tabId) ? state.tabs.get(signal.tabId) : null;
      if (Number.isInteger(signal.tabId) && !prev) {
        upsertTab(state, signal, now, { unknown: true });
        wake = true; // Unknown yet: check it (fail open).
      } else if (prev) {
        if (signal.url) upsertTab(state, signal, now, {});
        wake = Boolean(isEmailVerificationTab(prev)) || Boolean(prev.unknown);
      }
      break;
    }
    case 'navigation':
    case 'tab_url_changed': {
      const prev = Number.isInteger(signal.tabId) ? state.tabs.get(signal.tabId) : null;
      const patch = {};
      if (signal.detected !== undefined) patch.detected = Boolean(signal.detected);
      if (signal.fieldType !== undefined) patch.fieldType = signal.fieldType;
      if (signal.channel !== undefined) patch.channel = signal.channel;
      if (signal.kind !== undefined) patch.kind = signal.kind;
      if (signal.unknown !== undefined) patch.unknown = Boolean(signal.unknown);
      upsertTab(state, signal, now, patch);
      wake = isAuthLikeUrl(signal.url) || Boolean(isEmailVerificationTab(prev ?? {}));
      break;
    }
    case 'tab_closed':
      if (Number.isInteger(signal.tabId)) state.tabs.delete(signal.tabId);
      break;
    default:
      // Unknown kinds change nothing; evaluatePolling() still fails open
      // while the state holds no positive "idle" evidence.
      break;
  }
  if (wake) state.lastWakeAt = now;
  const evaluated = evaluatePolling(state, now);
  return { ...evaluated, wake, kind };
}

export function notePoll(state, now = Date.now()) {
  if (state && typeof state === 'object') state.lastPollAt = now;
  return state;
}

export function isPollDue(state, now = Date.now(), lastPollAt = state?.lastPollAt) {
  if (!Number.isFinite(lastPollAt) || lastPollAt <= 0) return true;
  return now - lastPollAt >= evaluatePolling(state, now).intervalMs;
}

export function nextPollDelayMs(state, now = Date.now(), lastPollAt = state?.lastPollAt) {
  const { intervalMs } = evaluatePolling(state, now);
  if (!Number.isFinite(lastPollAt) || lastPollAt <= 0) return 0;
  return Math.max(0, intervalMs - (now - lastPollAt));
}

// Map a content-script FIELD_STATUS reply (or its absence) to a poll signal.
// Absence is information too: a tab whose content script has not answered
// may still be mounting its OTP widget, so it maps to `unknown` (fail open),
// never to `no_field`.
export function signalsFromFieldStatus(status, { tabId = null, url = null, origin = null } = {}) {
  const base = { tabId, url: url ?? null, origin: status?.origin ?? origin ?? null };
  if (!status || typeof status !== 'object') return { ...base, kind: 'unknown' };
  // A muted origin opted out of chips/polling for that site.
  if (status.muted) return { ...base, kind: 'no_field' };
  if (!status.detected) return { ...base, kind: 'no_field' };
  if (status.fieldType === 'link-prompt' || status.type === 'link-prompt') {
    return { ...base, kind: 'link_prompt_detected', fieldType: 'link-prompt', channel: 'email' };
  }
  return {
    ...base,
    kind: 'field_detected',
    fieldType: status.fieldType ?? status.type ?? null,
    channel: status.channel ?? null
  };
}
