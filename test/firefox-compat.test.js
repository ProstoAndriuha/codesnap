import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { importBackground } from './content-harness.js';
import { SessionStore } from '../src/sessions.js';
import { connectPrimary, describeAuthError, getAccessTokens } from '../src/auth.js';
import { connectLocalProvider, LOCAL_PROVIDER_HOST_ORIGINS } from '../src/local-mail.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('build:firefox strips Chrome-only keys, omits offscreen files, and adds AMO + gecko_android settings', () => {
  execFileSync(process.execPath, [resolve(ROOT, 'scripts/build-firefox.js')], { cwd: ROOT });
  const fxManifest = JSON.parse(readFileSync(resolve(ROOT, 'dist-firefox/manifest.json'), 'utf8'));
  const chromeManifest = JSON.parse(readFileSync(resolve(ROOT, 'manifest.json'), 'utf8'));

  assert.equal(fxManifest.manifest_version, 3);
  assert.equal(fxManifest.version, chromeManifest.version);
  assert.equal(Object.hasOwn(fxManifest, 'key'), false);
  assert.equal(Object.hasOwn(fxManifest, 'minimum_chrome_version'), false);
  assert.equal(Object.hasOwn(fxManifest, 'oauth2'), false);
  assert.equal(fxManifest.permissions.includes('offscreen'), false);
  assert.deepEqual(fxManifest.background, { scripts: ['src/background.js'], type: 'module' });
  assert.equal(fxManifest.browser_specific_settings.gecko.id, 'codesnap-otp@fundingbotsecret.pp.ua');
  assert.equal(fxManifest.browser_specific_settings.gecko.strict_min_version, '140.0');
  assert.deepEqual(fxManifest.browser_specific_settings.gecko.data_collection_permissions, { required: ['none'] });
  assert.equal(fxManifest.browser_specific_settings.gecko_android.strict_min_version, '142.0');

  assert.equal(existsSync(resolve(ROOT, 'dist-firefox/src/offscreen.html')), false);
  assert.equal(existsSync(resolve(ROOT, 'dist-firefox/src/offscreen.js')), false);
  assert.equal(existsSync(resolve(ROOT, 'dist-firefox/src/background.js')), true);

  // Chrome manifest remains intact
  assert.ok(chromeManifest.key);
  assert.ok(chromeManifest.oauth2);
});

test('Firefox-like chrome.identity mock (launchWebAuthFlow + getRedirectURL only) connects and reads tokens without Chrome-only APIs', async () => {
  const prior = { chrome: globalThis.chrome, fetch: globalThis.fetch, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator') };
  const memory = { extraAccounts: [] };
  const fxRedirect = 'https://11111111-2222-4333-8444-555555555555.extensions.allizom.org/';
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0' } });
  globalThis.chrome = {
    runtime: { id: 'codesnap-otp@fundingbotsecret.pp.ua' },
    identity: {
      getRedirectURL: () => fxRedirect,
      launchWebAuthFlow: async ({ url }) => {
        const req = new URL(url);
        assert.equal(req.searchParams.get('redirect_uri'), fxRedirect);
        const state = req.searchParams.get('state');
        return `${fxRedirect}#access_token=fx-token&token_type=Bearer&expires_in=3600&scope=${encodeURIComponent('https://www.googleapis.com/auth/gmail.readonly')}&state=${state}`;
      }
      // Intentionally no getAuthToken and no removeCachedAuthToken
    },
    storage: {
      session: { get: async () => memory, set: async val => Object.assign(memory, val) },
      local: { get: async () => ({}) }
    }
  };
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ emailAddress: 'fxuser@example.com' }) });
  try {
    assert.equal(await connectPrimary(), 'fxuser@example.com');
    const tokens = await getAccessTokens('all');
    assert.deepEqual(tokens.map(t => t.email), ['fxuser@example.com']);
    const errText = describeAuthError(new Error('not signed in'), 'codesnap-otp@fundingbotsecret.pp.ua');
    assert.equal(/Chrome profile/i.test(errText), false);
    assert.match(errText, /browser profile/i);
  } finally {
    globalThis.chrome = prior.chrome;
    globalThis.fetch = prior.fetch;
    if (prior.navigator) Object.defineProperty(globalThis, 'navigator', prior.navigator);
    else delete globalThis.navigator;
  }
});

test('SessionStore persists across MV3 Event Page restarts via chrome.storage.session and prunes expired entries', async () => {
  const prior = globalThis.chrome;
  const sessionBag = {};
  globalThis.chrome = {
    storage: {
      session: {
        get: async key => ({ [key]: sessionBag[key] }),
        set: async obj => { Object.assign(sessionBag, obj); }
      }
    }
  };
  try {
    const now = 1_700_000_000_000;
    const storeA = new SessionStore('testSessions');
    const s1 = storeA.start('10:0', 'https://example.com', 'generic', { fieldId: 'otp' }, now);
    storeA.set('10:0', { ...s1, status: 'found', code: '483921', timestamp: now });
    storeA.start('11:0', 'https://old.example', 'generic', {}, now - 900_000);

    // Simulate background Event Page restart with a brand-new SessionStore instance
    const storeB = new SessionStore('testSessions');
    await storeB.hydrate(now + 10_000);
    assert.equal(storeB.get('10:0')?.code, '483921');
    assert.equal(storeB.valid('10:0', 'https://example.com', s1.sessionId, now + 10_000)?.code, '483921');
    assert.equal(storeB.get('11:0'), undefined);

    storeB.deleteTab(10);
    const storeC = new SessionStore('testSessions');
    await storeC.hydrate(now + 12_000);
    assert.equal(storeC.get('10:0'), undefined);
  } finally {
    globalThis.chrome = prior;
  }
});

test('Firefox background without chrome.offscreen, contextMenus, commands, or setAccessLevel supports DOM clipboard fallback, 45s auto-clear, and moz-extension:// senders', async () => {
  const prior = {
    chrome: globalThis.chrome,
    navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
    document: globalThis.document,
    setInterval: globalThis.setInterval
  };
  let onMessage;
  let onAlarm;
  const clipboardWrites = [];
  const sessionBag = {};
  globalThis.setInterval = () => 1;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:142.0) Gecko/142.0 Firefox/142.0',
      clipboard: { writeText: async text => { clipboardWrites.push(text); } }
    }
  });
  globalThis.chrome = {
    // No offscreen, no contextMenus, no commands, no windows, no storage.local.setAccessLevel
    storage: {
      local: { get: async () => ({ autoClearClipboard: true }), set: async () => {} },
      session: {
        get: async key => (typeof key === 'string' ? { [key]: sessionBag[key] } : sessionBag),
        set: async obj => { Object.assign(sessionBag, obj); }
      },
      onChanged: { addListener() {} }
    },
    alarms: {
      create() {},
      onAlarm: { addListener(fn) { onAlarm = fn; } }
    },
    tabs: { onRemoved: { addListener() {} }, onUpdated: { addListener() {} } },
    runtime: {
      id: 'codesnap-otp@fundingbotsecret.pp.ua',
      getURL: path => `moz-extension://11111111-2222-4333-8444-555555555555/${path}`,
      onMessage: { addListener(fn) { onMessage = fn; } },
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} }
    }
  };
  try {
    await importBackground(`../src/background.js?fx=${Math.random()}`);
    const send = (request, sender = {}) => new Promise(res => onMessage(request, sender, res));

    // COPY_CLIPBOARD uses background DOM navigator.clipboard fallback
    const copied = await send({ type: 'COPY_CLIPBOARD', text: '918273' });
    assert.equal(copied.status, 'copied');
    assert.deepEqual(clipboardWrites, ['918273']);

    // 45-second auto-clear alarm clears clipboard via background DOM fallback
    await onAlarm({ name: 'codesnap-clear-clipboard' });
    assert.deepEqual(clipboardWrites, ['918273', '']);
    assert.equal(sessionBag.clipboardClearActive, false);

    // moz-extension:// popup sender is trusted for LOCAL_MAIL_ACTION and LICENSE_ACTION
    const mozPopupSender = { url: 'moz-extension://11111111-2222-4333-8444-555555555555/src/popup.html' };
    const licenseRes = await send({ type: 'LICENSE_ACTION', payload: { command: 'status' } }, mozPopupSender);
    assert.equal(licenseRes.status, 'ok');
    const localRes = await send({ type: 'LOCAL_MAIL_ACTION', payload: { command: 'list' } }, mozPopupSender);
    assert.equal(localRes.status, 'ok');
  } finally {
    globalThis.chrome = prior.chrome;
    globalThis.document = prior.document;
    globalThis.setInterval = prior.setInterval;
    if (prior.navigator) Object.defineProperty(globalThis, 'navigator', prior.navigator);
    else delete globalThis.navigator;
  }
});

test('local-mail checks chrome.permissions.contains before permissions.request and supports Firefox extensions.allizom.org Outlook PKCE redirect', async () => {
  const prior = { chrome: globalThis.chrome, fetch: globalThis.fetch };
  const localStore = { localApiAccounts: [] };
  let requestCalls = 0;
  const fxOutlookRedirect = 'https://11111111-2222-4333-8444-555555555555.extensions.allizom.org/outlook';

  globalThis.chrome = {
    permissions: {
      contains: async ({ origins }) => origins.every(o => LOCAL_PROVIDER_HOST_ORIGINS.outlook_pkce.includes(o)),
      request: async () => { requestCalls++; throw new Error('permissions.request may only be called from a user input handler'); }
    },
    identity: {
      getRedirectURL: path => `https://11111111-2222-4333-8444-555555555555.extensions.allizom.org/${path}`,
      launchWebAuthFlow: async ({ url }) => {
        const u = new URL(url);
        assert.equal(u.searchParams.get('redirect_uri'), fxOutlookRedirect);
        return `${fxOutlookRedirect}?code=auth-code-123&state=${u.searchParams.get('state')}`;
      }
    },
    storage: {
      local: {
        get: async () => localStore,
        set: async obj => Object.assign(localStore, obj)
      }
    }
  };
  globalThis.fetch = async url => {
    if (String(url).includes('/oauth2/v2.0/token')) {
      return { ok: true, status: 200, json: async () => ({ access_token: 'ms-tok', refresh_token: 'ms-ref', expires_in: 3600 }) };
    }
    return { ok: true, status: 200, json: async () => ({ mail: 'fx-outlook@example.com' }) };
  };
  try {
    const res = await connectLocalProvider({ provider: 'outlook_pkce', clientId: '12345678-1234-1234-1234-1234567890ab' });
    assert.equal(res.account.email, 'fx-outlook@example.com');
    assert.equal(requestCalls, 0);

    // Denial when permission is not pre-granted
    globalThis.chrome.permissions.contains = async () => false;
    globalThis.chrome.permissions.request = async () => false;
    await assert.rejects(
      connectLocalProvider({ provider: 'fastmail_jmap', apiToken: 'fmu1-test' }),
      { message: 'LOCAL_PERMISSION_DENIED' }
    );
  } finally {
    globalThis.chrome = prior.chrome;
    globalThis.fetch = prior.fetch;
  }
});

test('popup requests optional host permissions in foreground submit handler before messaging background', async () => {
  const html = readFileSync(new URL('../src/popup.html', import.meta.url), 'utf8');
  const code = readFileSync(new URL('../src/popup.js', import.meta.url), 'utf8').replace(/^import .*;\r?\n/gm, '');
  const dom = new JSDOM(html, { url: 'https://extension-test.invalid', runScripts: 'outside-only' });
  const { window } = dom;
  const events = [];
  let grantPermission = true;

  window.listAccounts = async () => ({ primaryEmail: null, extras: [], mailAccounts: [] });
  window.LOCAL_MAIL_PROVIDERS = { fastmail: { name: 'Fastmail' }, outlook: { name: 'Outlook / Hotmail' } };
  window.LOCAL_PROVIDER_HOST_ORIGINS = LOCAL_PROVIDER_HOST_ORIGINS;
  window.chrome = {
    i18n: { getMessage: () => '' },
    permissions: {
      request: async ({ origins }) => {
        events.push({ step: 'permissions.request', origins });
        return grantPermission;
      }
    },
    runtime: {
      getManifest: () => ({ version: '1.5.0' }),
      sendMessage: async request => {
        if (request.type === 'LOCAL_MAIL_ACTION') events.push({ step: 'sendMessage', provider: request.payload.provider });
        return { status: 'ok', account: { id: 'fastmail:u@fm.com', provider: 'fastmail', email: 'u@fm.com' } };
      }
    },
    tabs: { query: async () => [{ id: 1, url: 'about:blank' }] },
    storage: { local: { get: async () => ({}), set: async () => {} } }
  };
  window.eval(code);
  await new Promise(r => setTimeout(r, 20));
  const $ = id => window.document.getElementById(id);

  // Denied permission aborts before messaging background
  grantPermission = false;
  $('provider').value = 'fastmail';
  $('provider').dispatchEvent(new window.Event('change'));
  $('fastmailToken').value = 'fmu1-denied';
  $('localApiForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(events, [{ step: 'permissions.request', origins: LOCAL_PROVIDER_HOST_ORIGINS.fastmail_jmap }]);

  // Granted permission requests first, then messages background
  events.length = 0;
  grantPermission = true;
  $('fastmailToken').value = 'fmu1-granted';
  $('localApiForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise(r => setTimeout(r, 20));
  assert.equal(events[0].step, 'permissions.request');
  assert.equal(events[1].step, 'sendMessage');
  assert.equal(events[1].provider, 'fastmail_jmap');
  dom.window.close();
});

test('popup.css includes mobile viewport and touch-target media queries for Firefox for Android', () => {
  const css = readFileSync(new URL('../src/popup.css', import.meta.url), 'utf8');
  assert.match(css, /@media\s*\(max-width:420px\)/);
  assert.match(css, /@media\s*\(pointer:coarse\)/);
  assert.match(css, /\.hotkey-hint[^{]*\{[^}]*display:none/);
});
