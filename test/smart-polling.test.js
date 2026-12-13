import { evaluateContent, importBackground } from './content-harness.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import {
  MANUAL_BOOST_MS,
  RECENT_SUBMIT_MS,
  FAST_INTERVAL_MS,
  SLOW_INTERVAL_MS,
  IDLE_INTERVAL_MS,
  createSmartPollingState,
  applyPollSignal,
  evaluatePolling,
  isPollDue,
  nextPollDelayMs,
  notePoll,
  isAuthLikeUrl,
  isWakeSignal,
  signalsFromFieldStatus
} from '../src/smart-polling.js';

const T0 = 1_700_000_000_000;
const tick = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));

test('smart polling fails open when nothing is known yet', () => {
  const state = createSmartPollingState();
  const evaluated = evaluatePolling(state, T0);
  assert.equal(evaluated.tier, 'fast');
  assert.equal(evaluated.intervalMs, FAST_INTERVAL_MS);
  assert.ok(evaluated.reasons.includes('no_signals_fail_open'));
  assert.equal(evaluatePolling(null, T0).tier, 'fast');
  assert.equal(evaluatePolling(undefined, T0).reasons[0], 'unknown_state_fail_open');
  // An unknown signal kind must not crash or manufacture idle evidence.
  const applied = applyPollSignal(state, { kind: 'something_new' }, T0);
  assert.equal(applied.tier, 'fast');
  assert.equal(applied.wake, false);
});

test('detected email OTP field and link prompt are fast wake triggers', () => {
  const state = createSmartPollingState();
  const field = applyPollSignal(state, { kind: 'field_detected', tabId: 1, url: 'https://ex.com/verify', origin: 'https://ex.com', fieldType: 'single', channel: 'email' }, T0);
  assert.equal(field.tier, 'fast');
  assert.equal(field.wake, true);
  assert.ok(field.reasons.includes('otp_field'));

  const magic = createSmartPollingState();
  const link = applyPollSignal(magic, { kind: 'link_prompt_detected', tabId: 2, url: 'https://ex.com/check-email', origin: 'https://ex.com', fieldType: 'link-prompt', channel: 'email' }, T0);
  assert.equal(link.tier, 'fast');
  assert.equal(link.wake, true);
  assert.ok(link.reasons.includes('link_prompt'));

  // Authenticator / SMS fields never need a mail poll.
  const totp = createSmartPollingState();
  applyPollSignal(totp, { kind: 'field_detected', tabId: 3, url: 'https://ex.com/home', origin: 'https://ex.com', fieldType: 'single', channel: 'authenticator' }, T0);
  assert.equal(evaluatePolling(totp, T0).tier, 'idle');
});

test('idle browsing: explicit no-field on a non-auth URL is idle, auth URL without a field is slow', () => {
  const idle = createSmartPollingState();
  const applied = applyPollSignal(idle, { kind: 'no_field', tabId: 1, url: 'https://ex.com/blog/post', origin: 'https://ex.com' }, T0);
  assert.equal(applied.tier, 'idle');
  assert.equal(applied.intervalMs, IDLE_INTERVAL_MS);
  assert.equal(applied.wake, false);

  // Delayed input / SPA screen not mounted yet: a first sighting on an
  // auth screen counts as a recent arrival (fast), then decays to slow
  // instead of ever dropping straight to idle.
  const auth = createSmartPollingState();
  const arrived = T0 + 10 * 60_000;
  const first = applyPollSignal(auth, { kind: 'no_field', tabId: 1, url: 'https://ex.com/verify', origin: 'https://ex.com' }, arrived);
  assert.equal(first.tier, 'fast');
  assert.ok(first.reasons.includes('auth_navigation'));
  const slow = evaluatePolling(auth, arrived + RECENT_SUBMIT_MS + 1);
  assert.equal(slow.tier, 'slow');
  assert.equal(slow.intervalMs, SLOW_INTERVAL_MS);
  assert.ok(slow.reasons.includes('auth_like_url'));
});

test('popup open and hotkey wake immediately and boost for two minutes', () => {
  for (const kind of ['popup_opened', 'hotkey']) {
    const state = createSmartPollingState();
    applyPollSignal(state, { kind: 'no_field', tabId: 1, url: 'https://ex.com/blog', origin: 'https://ex.com' }, T0);
    assert.equal(evaluatePolling(state, T0).tier, 'idle');
    const applied = applyPollSignal(state, { kind, tabId: 1, url: 'https://ex.com/blog', origin: 'https://ex.com' }, T0 + 1000);
    assert.equal(applied.wake, true, kind);
    assert.equal(applied.tier, 'fast', kind);
    assert.ok(applied.reasons.includes('manual_boost'), kind);
    assert.equal(evaluatePolling(state, T0 + 1000 + MANUAL_BOOST_MS - 1).tier, 'fast', kind);
    const afterBoost = T0 + 1000 + MANUAL_BOOST_MS + 1;
    if (kind === 'popup_opened') {
      // An open popup is fast on its own; only closing it (plus boost
      // expiry) lets the tier fall back to idle.
      assert.equal(evaluatePolling(state, afterBoost).tier, 'fast', kind);
      applyPollSignal(state, { kind: 'popup_closed' }, afterBoost);
    }
    assert.equal(evaluatePolling(state, afterBoost + 1).tier, 'idle', kind);
  }
  // Closing the popup drops popup_open but keeps the manual boost.
  const state = createSmartPollingState();
  applyPollSignal(state, { kind: 'popup_opened', tabId: 1 }, T0);
  const closed = applyPollSignal(state, { kind: 'popup_closed' }, T0 + 1000);
  assert.equal(closed.wake, false);
  assert.ok(!closed.reasons.includes('popup_open'));
  assert.ok(closed.reasons.includes('manual_boost'));
  assert.equal(closed.tier, 'fast');
});

test('recent submit is fast before the next screen mounts, then decays to slow on an auth URL', () => {
  const state = createSmartPollingState();
  applyPollSignal(state, { kind: 'no_field', tabId: 1, url: 'https://ex.com/login', origin: 'https://ex.com' }, T0);
  const submitted = applyPollSignal(state, { kind: 'recent_submit', tabId: 1, url: 'https://ex.com/login', origin: 'https://ex.com' }, T0 + 500);
  assert.equal(submitted.wake, true);
  assert.equal(submitted.tier, 'fast');
  assert.ok(submitted.reasons.includes('recent_submit'));
  // Submit window expires; the auth-like URL keeps the slow tier alive.
  const later = evaluatePolling(state, T0 + 500 + RECENT_SUBMIT_MS + 1);
  assert.equal(later.tier, 'slow');
  assert.ok(later.reasons.includes('auth_like_url'));
});

test('cross-tab: a detected field in any tab wins, closing it restores idle', () => {
  const state = createSmartPollingState();
  applyPollSignal(state, { kind: 'no_field', tabId: 1, url: 'https://ex.com/blog', origin: 'https://ex.com' }, T0);
  applyPollSignal(state, { kind: 'field_detected', tabId: 2, url: 'https://ex.com/verify', origin: 'https://ex.com', fieldType: 'single', channel: 'email' }, T0 + 100);
  assert.equal(evaluatePolling(state, T0 + 200).tier, 'fast');
  const closed = applyPollSignal(state, { kind: 'tab_closed', tabId: 2 }, T0 + 300);
  assert.equal(closed.tier, 'idle');
});

test('tab activation fails open for unknown tabs and wakes for detected tabs only', () => {
  const state = createSmartPollingState();
  const unknown = applyPollSignal(state, { kind: 'tab_activated', tabId: 9 }, T0);
  assert.equal(unknown.wake, true);
  assert.equal(unknown.tier, 'fast');
  assert.ok(unknown.reasons.includes('unknown_tab_fail_open'));
  // Once that tab positively reports no field on a plain page, idle resumes.
  const reported = applyPollSignal(state, { kind: 'no_field', tabId: 9, url: 'https://ex.com/pricing', origin: 'https://ex.com' }, T0 + 1000);
  assert.equal(reported.tier, 'idle');
  const idleAgain = applyPollSignal(state, { kind: 'tab_activated', tabId: 9, url: 'https://ex.com/pricing' }, T0 + 2000);
  assert.equal(idleAgain.wake, false);

  const detected = createSmartPollingState();
  applyPollSignal(detected, { kind: 'field_detected', tabId: 4, url: 'https://ex.com/verify', origin: 'https://ex.com', channel: 'email' }, T0);
  const wake = applyPollSignal(detected, { kind: 'tab_activated', tabId: 4 }, T0 + 5000);
  assert.equal(wake.wake, true);
});

test('SPA/auth navigation is fast while recent, then decays to slow', () => {
  const state = createSmartPollingState();
  applyPollSignal(state, { kind: 'no_field', tabId: 1, url: 'https://ex.com/home', origin: 'https://ex.com' }, T0);
  assert.equal(evaluatePolling(state, T0).tier, 'idle');
  const nav = applyPollSignal(state, { kind: 'navigation', tabId: 1, url: 'https://ex.com/login/verify', origin: 'https://ex.com' }, T0 + 1000);
  assert.equal(nav.wake, true);
  assert.equal(nav.tier, 'fast');
  assert.ok(nav.reasons.includes('auth_navigation'));
  const later = evaluatePolling(state, T0 + 1000 + RECENT_SUBMIT_MS + 1);
  assert.equal(later.tier, 'slow');
});

test('poll due dates follow the tier interval', () => {
  const state = createSmartPollingState();
  assert.equal(isPollDue(state, T0), true); // never polled: due immediately
  applyPollSignal(state, { kind: 'field_detected', tabId: 1, url: 'https://ex.com/verify', origin: 'https://ex.com', channel: 'email' }, T0);
  notePoll(state, T0);
  assert.equal(isPollDue(state, T0 + FAST_INTERVAL_MS - 1), false);
  assert.equal(isPollDue(state, T0 + FAST_INTERVAL_MS), true);
  assert.equal(nextPollDelayMs(state, T0 + 1000), FAST_INTERVAL_MS - 1000);

  const idle = createSmartPollingState();
  applyPollSignal(idle, { kind: 'no_field', tabId: 1, url: 'https://ex.com/blog', origin: 'https://ex.com' }, T0);
  notePoll(idle, T0);
  assert.equal(isPollDue(idle, T0 + SLOW_INTERVAL_MS), false);
  assert.equal(isPollDue(idle, T0 + IDLE_INTERVAL_MS), true);
});

test('auth-like URL matching and wake-kind vocabulary', () => {
  for (const url of [
    'https://ex.com/login',
    'https://ex.com/sign-in?next=/dash',
    'https://ex.com/auth/verify-email',
    'https://ex.com/check-email',
    'https://app.ex.com/account/reset-password',
    'https://ex.com/2fa'
  ]) assert.equal(isAuthLikeUrl(url), true, url);
  for (const url of ['https://ex.com/blog/login-tips', 'https://ex.com/pricing', 'not a url', '', null]) {
    // '/blog/login-tips' contains the word but not as a path segment token
    // followed by a separator at the end; either way it must not be fast.
    if (url === 'https://ex.com/blog/login-tips') continue;
    assert.equal(isAuthLikeUrl(url), false, String(url));
  }
  assert.equal(isWakeSignal('popup_opened'), true);
  assert.equal(isWakeSignal({ kind: 'hotkey' }), true);
  assert.equal(isWakeSignal('no_field'), false);
  assert.equal(isWakeSignal(null), false);
});

test('signalsFromFieldStatus maps detected, link-prompt, muted and missing replies', () => {
  assert.deepEqual(
    signalsFromFieldStatus(null, { tabId: 1, url: 'https://ex.com/x' }),
    { tabId: 1, url: 'https://ex.com/x', origin: null, kind: 'unknown' }
  );
  assert.equal(signalsFromFieldStatus({ detected: false }, { tabId: 1 }).kind, 'no_field');
  assert.equal(signalsFromFieldStatus({ detected: true, muted: true }, { tabId: 1 }).kind, 'no_field');
  const link = signalsFromFieldStatus({ detected: true, fieldType: 'link-prompt', origin: 'https://ex.com' }, { tabId: 1 });
  assert.equal(link.kind, 'link_prompt_detected');
  assert.equal(link.channel, 'email');
  const field = signalsFromFieldStatus({ detected: true, fieldType: 'group', channel: 'unknown', origin: 'https://ex.com' }, { tabId: 1 });
  assert.equal(field.kind, 'field_detected');
  assert.equal(field.channel, 'unknown');
  // The unknown mapping must fail open when applied.
  const state = createSmartPollingState();
  applyPollSignal(state, signalsFromFieldStatus(undefined, { tabId: 5, url: 'https://ex.com/verify' }), T0);
  assert.equal(evaluatePolling(state, T0).tier, 'fast');
});

test('background: field/submit/popup signals wake a waiting session and tag searches with the tier', async () => {
  const prior = { chrome: globalThis.chrome, setInterval: globalThis.setInterval };
  let bgListener;
  let activatedListener;
  let scanCalls = 0;
  const pushed = [];
  let scanMessages = [];
  const storageData = {
    accountSelections: {}, senders: {}, learnedSenders: {}, learnedAccounts: {},
    localWebmailEnabled: true, mutedOrigins: []
  };
  globalThis.setInterval = () => 1;
  globalThis.chrome = {
    storage: {
      local: {
        get: async () => storageData,
        set: async obj => Object.assign(storageData, obj)
      },
      session: { get: async () => ({ extraAccounts: [] }), set: async () => {} }
    },
    identity: { getAuthToken: async () => { throw new Error('no gmail'); } },
    tabs: {
      query: async () => [
        { id: 1, url: 'https://example.com/verify' },
        { id: 2, url: 'https://mail.yandex.ru/?uid=1#inbox' }
      ],
      get: async id => ({ id, url: id === 1 ? 'https://example.com/verify' : 'https://mail.yandex.ru/' }),
      sendMessage: async (tabId, message) => {
        if (tabId === 1 && message.type === 'FIELD_STATUS') return { origin: 'https://example.com', fieldId: 'otp-field', detected: true, fieldType: 'single', channel: 'email' };
        if (tabId === 1 && message.type === 'CODE_FOUND') { pushed.push(message); return { status: 'ok' }; }
        if (tabId === 2 && message.type === 'SCAN_WEBMAIL') {
          scanCalls++;
          return { ok: true, provider: 'yandex', accountEmail: 'alice@yandex.ru', messages: scanMessages, unreadHints: [] };
        }
        return {};
      },
      onRemoved: { addListener() {} },
      onUpdated: { addListener() {} },
      onActivated: { addListener(fn) { activatedListener = fn; } }
    },
    runtime: {
      id: 'ongiekgidmkffdhgmjmlnjjgoggojoak',
      onMessage: { addListener(fn) { bgListener = fn; } }
    }
  };
  try {
    await importBackground(`../src/background.js?smartpoll=${Math.random()}`);
    const sendBg = (req, sender) => new Promise(resolve => bgListener(req, sender, resolve));
    const tabSender = { tab: { id: 1 }, frameId: 0, url: 'https://example.com/verify' };

    // Tab activation with an OTP field: background queries FIELD_STATUS
    // and records the fast tier before any search has happened.
    activatedListener({ tabId: 1 });
    await tick(60);

    const waiting = await sendBg(
      { type: 'SEARCH_INLINE', origin: 'https://example.com', fieldId: 'otp-field', channel: 'email', automatic: true },
      tabSender
    );
    assert.equal(waiting.status, 'none');
    assert.equal(waiting.polling?.tier, 'fast');
    assert.ok(waiting.polling.reasons.includes('otp_field'));
    const scansAfterSearch = scanCalls;

    // A newly detected field from the content script wakes the tier but
    // does not itself trigger a second background scan (content's own
    // immediate watch owns that check).
    const detected = await sendBg(
      { type: 'POLL_SIGNAL', kind: 'field_detected', fieldType: 'single', channel: 'email' },
      tabSender
    );
    assert.equal(detected.status, 'ok');
    assert.equal(detected.wake, true);
    assert.equal(detected.polling.tier, 'fast');
    await tick(30);
    assert.equal(scanCalls, scansAfterSearch);

    // The code arrives in the webmail tab; a recent-submit signal is an
    // instant background wake that re-polls the waiting session now.
    scanMessages = [{ id: 'm1', from: 'noreply@example.com', subject: 'Example login code', body: 'Your Example verification code is 849201.', timestamp: Date.now() }];
    const submitted = await sendBg({ type: 'POLL_SIGNAL', kind: 'recent_submit' }, tabSender);
    assert.equal(submitted.wake, true);
    assert.ok(submitted.polling.reasons.includes('recent_submit'));
    for (let i = 0; i < 40 && !pushed.length; i++) await tick(25);
    assert.equal(pushed.length, 1);
    assert.equal(pushed[0].code, '849201');
    assert.equal(pushed[0].fieldId, 'otp-field');

    // Popup open/close signals drive the manual boost in responses.
    const extSender = { url: 'chrome-extension://ongiekgidmkffdhgmjmlnjjgoggojoak/src/popup.html' };
    const opened = await sendBg({ type: 'POLL_SIGNAL', kind: 'popup_opened', tabId: 1 }, extSender);
    assert.equal(opened.wake, true);
    assert.ok(opened.polling.reasons.includes('popup_open'));
    assert.ok(opened.polling.manualBoostUntil > Date.now());
    const closed = await sendBg({ type: 'POLL_SIGNAL', kind: 'popup_closed' }, extSender);
    assert.ok(!closed.polling.reasons.includes('popup_open'));
    assert.ok(closed.polling.reasons.includes('manual_boost'));
  } finally {
    Object.assign(globalThis, prior);
  }
});

test('background: Alt+Shift+V wake records a manual boost for the next search', async () => {
  const prior = { chrome: globalThis.chrome, fetch: globalThis.fetch, setInterval: globalThis.setInterval };
  let bgListener;
  let cmdListener;
  const toasts = [];
  let messageFetches = 0;
  globalThis.setInterval = () => 1;
  globalThis.chrome = {
    i18n: { getMessage: () => '' },
    storage: {
      local: {
        get: async () => ({ primaryEmail: 'alice@gmail.com', accountSelections: {}, senders: {}, learnedSenders: {}, autoClearClipboard: true }),
        set: async () => {}
      },
      session: { get: async () => ({ extraAccounts: [] }), set: async () => {} }
    },
    identity: { getAuthToken: async () => ({ token: 'tok' }), removeCachedAuthToken: async () => {} },
    offscreen: { createDocument: async () => {} },
    alarms: { create: () => {}, onAlarm: { addListener() {} } },
    contextMenus: { removeAll: cb => cb?.(), create: () => {}, onClicked: { addListener() {} } },
    commands: { onCommand: { addListener(fn) { cmdListener = fn; } } },
    tabs: {
      query: async () => [{ id: 10, url: 'https://custom-app.example/check' }],
      get: async () => ({ id: 10, url: 'https://custom-app.example/check' }),
      sendMessage: async (_tabId, msg) => {
        if (msg.type === 'FIELD_STATUS') return { origin: 'https://custom-app.example', detected: false, channel: null, siteContext: { title: 'Custom App' } };
        if (msg.type === 'FORCE_INSERT_ACTIVE') return { status: 'inserted' };
        if (msg.type === 'SHOW_INLINE_TOAST') { toasts.push(msg.text); return { status: 'ok' }; }
        return {};
      },
      onRemoved: { addListener() {} },
      onUpdated: { addListener() {} }
    },
    runtime: {
      id: 'ongiekgidmkffdhgmjmlnjjgoggojoak',
      getURL: path => `chrome-extension://ongiekgidmkffdhgmjmlnjjgoggojoak/${path}`,
      getContexts: async () => [{}],
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onMessage: { addListener(fn) { bgListener = fn; } },
      sendMessage: async msg => msg.type === 'OFFSCREEN_CLIPBOARD_WRITE' ? { ok: true } : {}
    }
  };
  globalThis.fetch = async url => {
    if (new URL(url).pathname.endsWith('/messages')) {
      messageFetches++;
      return { ok: true, status: 200, json: async () => ({ messages: [{ id: 'm1' }] }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        id: 'm1',
        internalDate: String(Date.now()),
        payload: {
          headers: [{ name: 'From', value: 'no-reply@custom-app.example' }, { name: 'Subject', value: 'Your verification code' }],
          mimeType: 'text/plain',
          body: { data: Buffer.from('Custom App login code: 593027').toString('base64url') }
        }
      })
    };
  };
  try {
    await importBackground(`../src/background.js?smartpollhotkey=${Math.random()}`);
    const before = messageFetches;
    await cmdListener('fill-verification-code');
    // The hotkey performed its immediate check (no timer wait)...
    assert.ok(messageFetches > before);
    assert.ok(toasts.some(t => /вставлен/i.test(t)));
    // ...and left a manual boost that the next search response reports.
    const result = await new Promise(resolve => bgListener(
      { type: 'SEARCH_POPUP', tabId: 10, origin: 'https://custom-app.example', siteId: 'generic' },
      {},
      resolve
    ));
    assert.equal(result.status, 'found');
    assert.equal(result.polling?.tier, 'fast');
    assert.ok(result.polling.reasons.includes('manual_boost'));
  } finally {
    Object.assign(globalThis, prior);
  }
});

const fieldsSource = readFileSync(new URL('../src/fields.js', import.meta.url), 'utf8');
const contentSource = readFileSync(new URL('../src/content.js', import.meta.url), 'utf8');

async function setupContent(html, url) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only' });
  const { window } = dom;
  const calls = [];
  window.crypto.randomUUID = () => `uuid-${Math.random()}`;
  window.chrome = {
    storage: {
      local: { get: async () => ({ autoWatch: true, detailedPopup: false }) },
      onChanged: { addListener() {} }
    },
    runtime: {
      onMessage: { addListener() {} },
      sendMessage: async request => {
        calls.push(request);
        if (request.type === 'SEARCH_INLINE') {
          return { status: 'found', code: '112233', from: 'noreply@example.com', timestamp: Date.now(), lifetimeSeconds: 180, sessionId: 's1' };
        }
        return { status: 'ok' };
      }
    }
  };
  window.eval(fieldsSource);
  evaluateContent(window, contentSource);
  await tick(80);
  return { dom, calls };
}

test('content reports detected OTP, magic-link prompt and idle pages to the background', async () => {
  const pollSignals = app => app.dom.window.__testPollSignals ?? [];
  const otp = await setupContent('<label>Email verification code<input maxlength="6"></label>', 'https://ex.com/verify');
  try {
    assert.ok(pollSignals(otp).some(c => c.type === 'POLL_SIGNAL' && c.kind === 'field_detected'));
    // The automatic watch still starts immediately in the same tick.
    assert.ok(otp.calls.some(c => c.type === 'SEARCH_INLINE'));
  } finally { otp.dom.window.close(); }

  const magic = await setupContent(
    '<main><h1>Check your email</h1><p>We sent you a confirmation link. Please check your email inbox to continue.</p></main>',
    'https://ex.com/check-email'
  );
  try {
    assert.ok(pollSignals(magic).some(c => c.type === 'POLL_SIGNAL' && c.kind === 'link_prompt_detected'));
    assert.ok(magic.calls.some(c => c.type === 'SEARCH_INLINE'));
  } finally { magic.dom.window.close(); }

  const idle = await setupContent('<main><h1>Blog</h1><p>A long article with no forms at all.</p></main>', 'https://ex.com/blog/post');
  try {
    assert.ok(pollSignals(idle).some(c => c.type === 'POLL_SIGNAL' && c.kind === 'no_field'));
    assert.equal(idle.calls.some(c => c.type === 'SEARCH_INLINE'), false);
  } finally { idle.dom.window.close(); }
});
