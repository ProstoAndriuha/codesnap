import { importBackground } from './content-harness.js';
import { toolbarBadgeText, toolbarBadgeGate, TOOLBAR_BADGE_MAX_CHARS } from '../src/core.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0));
};

test('toolbar badge text fits the badge and truncates longer codes with an indicator', () => {
  assert.equal(TOOLBAR_BADGE_MAX_CHARS, 4);
  assert.equal(toolbarBadgeText('1234'), '1234');
  assert.equal(toolbarBadgeText('483921'), '483…');
  assert.equal(toolbarBadgeText(' 12345 '), '123…');
  assert.equal(toolbarBadgeText(''), '');
  assert.equal(toolbarBadgeText(null), '');
  assert.equal(toolbarBadgeText(undefined), '');
});

test('toolbar badge gate is off by default and blocks paused or muted origins', () => {
  // Disabled by default: anything other than an explicit true opt-in stays hidden.
  assert.equal(toolbarBadgeGate({}), false);
  assert.equal(toolbarBadgeGate({ enabled: undefined }), false);
  assert.equal(toolbarBadgeGate({ enabled: false }), false);
  assert.equal(toolbarBadgeGate({ enabled: true }), true);
  assert.equal(toolbarBadgeGate({ enabled: true, autoWatch: true }), true);
  // Never while paused (autoWatch off is the paused state).
  assert.equal(toolbarBadgeGate({ enabled: true, autoWatch: false }), false);
  // Never on a muted/snoozed site.
  assert.equal(toolbarBadgeGate({ enabled: true, mutedOrigins: ['https://auth.example.com'], origin: 'https://auth.example.com' }), false);
  assert.equal(toolbarBadgeGate({ enabled: true, mutedOrigins: ['https://other.example'], origin: 'https://auth.example.com' }), true);
});

async function setupBackground(storeOverrides = {}) {
  const prior = { chrome: globalThis.chrome, fetch: globalThis.fetch, setInterval: globalThis.setInterval };
  const store = {
    senders: {},
    learnedSenders: {},
    primaryEmail: 'owner@example.com',
    accountSelections: {},
    mutedOrigins: [],
    autoWatch: true,
    ...storeOverrides
  };
  const badgeTexts = [];
  const alarmsCreated = [];
  const alarmsCleared = [];
  let listener;
  let storageListener;
  let alarmListener;
  globalThis.setInterval = () => 1;
  globalThis.chrome = {
    storage: {
      local: {
        get: async keys => {
          const list = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(list.filter(key => key in store).map(key => [key, store[key]]));
        },
        set: async value => Object.assign(store, value)
      },
      session: { get: async () => ({ extraAccounts: [] }), set: async () => {} },
      onChanged: { addListener(fn) { storageListener = fn; } }
    },
    identity: { getAuthToken: async () => ({ token: 'token' }), removeCachedAuthToken: async () => {} },
    action: {
      setBadgeText: async ({ text }) => { badgeTexts.push(text); },
      setBadgeBackgroundColor: async () => {}
    },
    alarms: {
      create: (name, options) => { alarmsCreated.push({ name, options }); },
      clear: async name => { alarmsCleared.push(name); },
      onAlarm: { addListener(fn) { alarmListener = fn; } }
    },
    tabs: {
      get: async () => ({ url: 'https://parent.test/login' }),
      query: async () => [],
      sendMessage: async (_id, message) => message.type === 'FIELD_STATUS'
        ? { origin: 'https://auth.example.com', fieldId: 'email-otp' }
        : { status: 'inserted' },
      onRemoved: { addListener() {} }, onUpdated: { addListener() {} }
    },
    runtime: { onMessage: { addListener(fn) { listener = fn; } } }
  };
  globalThis.fetch = async url => {
    const path = new URL(url).pathname;
    const data = path.endsWith('/messages') ? { messages: [{ id: 'mail-1' }] } :
      { id: 'mail-1', internalDate: String(Date.now()), payload: { headers: [{ name: 'From', value: 'codes@example.com' }, { name: 'Subject', value: 'Example code' }], mimeType: 'text/plain', body: { data: Buffer.from('Your verification code is 483921').toString('base64url') } } };
    return { ok: true, status: 200, json: async () => data };
  };
  await importBackground(`../src/background.js?badge=${Math.random()}`);
  const send = (request, sender) => new Promise(resolve => listener(request, sender, resolve));
  const inlineSender = { tab: { id: 8 }, frameId: 4, url: 'https://auth.example.com/login' };
  const search = () => send({ type: 'SEARCH_INLINE', origin: 'https://auth.example.com', fieldId: 'email-otp', channel: 'email', detectedAt: Date.now() - 1000 }, inlineSender);
  const restore = () => { globalThis.chrome = prior.chrome; globalThis.fetch = prior.fetch; globalThis.setInterval = prior.setInterval; };
  return { store, badgeTexts, alarmsCreated, alarmsCleared, send, search, inlineSender, restore, get storageListener() { return storageListener; }, get alarmListener() { return alarmListener; } };
}

test('badge stays hidden by default, appears truncated when opted in, and clears on alarm expiry and insert', async () => {
  const ctx = await setupBackground();
  try {
    const found = await ctx.search();
    assert.equal(found.code, '483921');
    assert.deepEqual(ctx.badgeTexts, [], 'no badge while the opt-in is unset (default off)');
    assert.deepEqual(ctx.alarmsCreated, []);

    // Opting in afterwards surfaces the latest fresh code from the existing session.
    ctx.store.showCodeInToolbarBadge = true;
    ctx.storageListener({ showCodeInToolbarBadge: { newValue: true } }, 'local');
    await flush();
    assert.deepEqual(ctx.badgeTexts, ['483…']);
    assert.equal(ctx.alarmsCreated.length, 1);
    assert.equal(ctx.alarmsCreated[0].name, 'codesnap-clear-toolbar-badge');
    assert.ok(ctx.alarmsCreated[0].options.when > Date.now());

    // Manual clear: turning the toggle back off clears the badge and its alarm.
    ctx.store.showCodeInToolbarBadge = false;
    ctx.storageListener({ showCodeInToolbarBadge: { newValue: false } }, 'local');
    await flush();
    assert.equal(ctx.badgeTexts.at(-1), '');
    assert.deepEqual(ctx.alarmsCleared, ['codesnap-clear-toolbar-badge']);

    // Opt back in, then the expiry alarm clears the badge.
    ctx.store.showCodeInToolbarBadge = true;
    ctx.storageListener({ showCodeInToolbarBadge: { newValue: true } }, 'local');
    await flush();
    assert.equal(ctx.badgeTexts.at(-1), '483…');
    await ctx.alarmListener({ name: 'codesnap-clear-toolbar-badge' });
    assert.equal(ctx.badgeTexts.at(-1), '');

    // Opt back in and insert the code: consumption clears the badge too.
    ctx.storageListener({ showCodeInToolbarBadge: { newValue: true } }, 'local');
    await flush();
    assert.equal(ctx.badgeTexts.at(-1), '483…');
    const inserted = await ctx.send({ type: 'INSERT_INLINE', origin: 'https://auth.example.com', sessionId: found.sessionId }, ctx.inlineSender);
    assert.equal(inserted.status, 'inserted');
    assert.equal(ctx.badgeTexts.at(-1), '');
  } finally { ctx.restore(); }
});

test('badge never shows while paused (autoWatch off) or on a muted site, and clears when paused', async () => {
  const paused = await setupBackground({ showCodeInToolbarBadge: true, autoWatch: false });
  try {
    const found = await paused.search();
    assert.equal(found.code, '483921');
    assert.deepEqual(paused.badgeTexts, [], 'no badge while paused');
  } finally { paused.restore(); }

  const muted = await setupBackground({ showCodeInToolbarBadge: true, mutedOrigins: ['https://auth.example.com'] });
  try {
    const found = await muted.search();
    assert.equal(found.code, '483921');
    assert.deepEqual(muted.badgeTexts, [], 'no badge on a muted origin');
  } finally { muted.restore(); }

  const live = await setupBackground({ showCodeInToolbarBadge: true });
  try {
    await live.search();
    assert.deepEqual(live.badgeTexts, ['483…']);
    live.store.autoWatch = false;
    live.storageListener({ autoWatch: { newValue: false } }, 'local');
    await flush();
    assert.equal(live.badgeTexts.at(-1), '', 'pausing clears a visible badge');
  } finally { live.restore(); }
});

test('popup Settings toggle for the toolbar badge is unchecked by default and persists changes', async () => {
  const html = readFileSync(new URL('../src/popup.html', import.meta.url), 'utf8');
  const code = readFileSync(new URL('../src/popup.js', import.meta.url), 'utf8').replace(/^import .*;\r?\n/gm, '');

  async function loadPopup(settings) {
    const dom = new JSDOM(html, { url: 'https://extension-test.invalid', runScripts: 'outside-only' });
    const { window } = dom;
    const sets = [];
    window.LOCAL_MAIL_PROVIDERS = { gmail: { name: 'Gmail' } };
    window.chrome = {
      i18n: { getMessage: () => '' },
      runtime: { getManifest: () => ({ version: '0.0.0' }), sendMessage: async () => ({ status: 'ok' }) },
      tabs: { query: async () => [{ id: 1, url: 'about:blank' }], sendMessage: async () => null },
      storage: { local: { get: async () => settings, set: async value => { sets.push(value); } } }
    };
    window.eval(code);
    await new Promise(resolve => setTimeout(resolve, 25));
    return { dom, window, sets };
  }

  const off = await loadPopup({});
  try {
    const box = off.window.document.getElementById('showCodeInToolbarBadge');
    assert.ok(box, 'Settings must expose the toolbar badge toggle');
    assert.equal(box.checked, false, 'toggle is disabled by default');
    box.checked = true;
    box.dispatchEvent(new off.window.Event('change'));
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(JSON.parse(JSON.stringify(off.sets)), [{ showCodeInToolbarBadge: true }]);
  } finally { off.dom.window.close(); }

  const on = await loadPopup({ showCodeInToolbarBadge: true });
  try {
    assert.equal(on.window.document.getElementById('showCodeInToolbarBadge').checked, true);
  } finally { on.dom.window.close(); }
});
