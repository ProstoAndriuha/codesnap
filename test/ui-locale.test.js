import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../src/popup.html', import.meta.url), 'utf8');
const popupCode = readFileSync(new URL('../src/popup.js', import.meta.url), 'utf8').replace(/^import .*;\r?\n/gm, '');
const browserMessages = {
  settingsTitle: 'Browser Settings',
  languageTitle: 'Browser Language',
  gmailAccounts: 'Browser Mail Accounts',
  allAccounts: 'Browser All Accounts'
};
const wait = (ms = 60) => new Promise(resolve => setTimeout(resolve, ms));

async function setup({ storedLocale, fetchImpl } = {}) {
  const dom = new JSDOM(html, { url: 'chrome-extension://ongiekgidmkffdhgmjmlnjjgoggojoak/src/popup.html', runScripts: 'outside-only' });
  const { window } = dom;
  const state = storedLocale === undefined ? {} : { uiLocale: storedLocale };
  const setCalls = [];
  const fetchCalls = [];

  window.siteForOrigin = () => 'generic';
  window.SITES = {};
  window.candidateIsFresh = () => true;
  window.listAccounts = async () => ({ primaryEmail: null, extras: [], mailAccounts: [] });
  window.connectPrimary = async () => 'user@gmail.com';
  window.connectAdditional = async () => 'extra@gmail.com';
  window.forgetAdditional = async () => {};
  window.describeAuthError = error => error.message;
  window.LOCAL_MAIL_PROVIDERS = { gmail: { name: 'Gmail (tab)' } };
  window.fetch = async url => {
    fetchCalls.push(String(url));
    if (!fetchImpl) return { ok: false };
    return fetchImpl(String(url));
  };

  window.chrome = {
    i18n: {
      getMessage: key => browserMessages[key] || '',
      getUILanguage: () => 'en'
    },
    runtime: {
      getManifest: () => ({ version: '1.5.0' }),
      getURL: path => `chrome-extension://ongiekgidmkffdhgmjmlnjjgoggojoak/${path}`,
      sendMessage: async request => {
        if (request.type === 'TOTP_ACTION') {
          return { status: 'ok', count: 0, accounts: [], siteMatch: { status: 'none' }, proStatus: { isPro: false }, clockState: { offsetSeconds: 0 } };
        }
        return { status: 'none', message: 'No recent verification email found.' };
      }
    },
    tabs: {
      query: async () => [{ id: 1, url: 'https://example.com/login' }],
      sendMessage: async () => ({ detected: true, channel: 'email' })
    },
    storage: {
      local: {
        get: async keys => {
          const wanted = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(wanted.filter(key => key in state).map(key => [key, state[key]]));
        },
        set: async values => {
          setCalls.push({ ...values });
          Object.assign(state, values);
        }
      }
    }
  };

  window.eval(popupCode);
  await wait();
  return { dom, window, state, setCalls, fetchCalls, $: id => window.document.getElementById(id) };
}

test('language selector offers Auto plus every _locales directory', () => {
  const dom = new JSDOM(html, { url: 'https://extension-test.invalid', runScripts: 'outside-only' });
  const select = dom.window.document.getElementById('uiLocale');
  assert.ok(select, 'popup Settings must contain #uiLocale select');
  const values = [...select.options].map(option => option.value);
  assert.equal(values[0], 'auto', 'Auto must be the default/first option');
  const localeDirs = readdirSync(new URL('../_locales/', import.meta.url), { withFileTypes: true })
    .filter(dir => dir.isDirectory()).map(dir => dir.name).sort();
  assert.deepEqual([...values.slice(1)].sort(), localeDirs);
  for (const locale of localeDirs) {
    assert.ok(select.querySelector(`option[value="${locale}"]`), `missing option for ${locale}`);
  }
  assert.match(popupCode, /SUPPORTED_UI_LOCALES = \['en', 'ru', 'uk', 'es', 'ja', 'ko', 'tr', 'zh_CN', 'zh_TW'\]/);
  assert.match(popupCode, /uiLocale/);
  assert.match(popupCode, /chrome\.runtime\.getURL\(`_locales\/\$\{selectedUiLocale\}\/messages\.json`\)/);
  assert.match(popupCode, /fetch\(url\)/);
  dom.window.close();
});

test('stored uiLocale overrides browser strings and missing keys fall back to chrome.i18n', async () => {
  const app = await setup({
    storedLocale: 'ru',
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        settingsTitle: { message: 'Override Settings' },
        languageTitle: { message: 'Override Language' }
        // gmailAccounts intentionally missing -> chrome.i18n fallback
      })
    })
  });
  try {
    assert.equal(app.$('uiLocale').value, 'ru');
    assert.deepEqual(app.fetchCalls, ['chrome-extension://ongiekgidmkffdhgmjmlnjjgoggojoak/_locales/ru/messages.json']);
    assert.equal(app.window.document.querySelector('[data-i18n="settingsTitle"]').textContent, 'Override Settings');
    assert.equal(app.window.document.querySelector('[data-i18n="languageTitle"]').textContent, 'Override Language');
    assert.equal(app.window.document.querySelector('[data-i18n="gmailAccounts"]').textContent, 'Browser Mail Accounts');
    assert.equal(app.window.document.documentElement.lang, 'ru');
  } finally {
    app.dom.window.close();
  }
});

test('changing the selector persists uiLocale and re-applies strings; Auto clears the override', async () => {
  const app = await setup({
    fetchImpl: async url => {
      const locale = url.match(/_locales\/([a-z]+)\//)[1];
      return { ok: true, json: async () => ({ settingsTitle: { message: `${locale} Settings` } }) };
    }
  });
  try {
    assert.equal(app.$('uiLocale').value, 'auto');
    assert.equal(app.fetchCalls.length, 0, 'Auto must not fetch a bundle');
    assert.equal(app.window.document.querySelector('[data-i18n="settingsTitle"]').textContent, 'Browser Settings');

    app.$('uiLocale').value = 'ja';
    app.$('uiLocale').dispatchEvent(new app.window.Event('change'));
    await wait();
    assert.deepEqual(app.setCalls.at(-1), { uiLocale: 'ja' });
    assert.equal(app.state.uiLocale, 'ja');
    assert.equal(app.window.document.querySelector('[data-i18n="settingsTitle"]').textContent, 'ja Settings');

    app.$('uiLocale').value = 'auto';
    app.$('uiLocale').dispatchEvent(new app.window.Event('change'));
    await wait();
    assert.deepEqual(app.setCalls.at(-1), { uiLocale: 'auto' });
    assert.equal(app.window.document.querySelector('[data-i18n="settingsTitle"]').textContent, 'Browser Settings');
  } finally {
    app.dom.window.close();
  }
});

test('Traditional Chinese can load the locale bundle and persist manual selection', async () => {
  const bundle = JSON.parse(readFileSync(new URL('../_locales/zh_TW/messages.json', import.meta.url), 'utf8'));
  const app = await setup({
    fetchImpl: async url => {
      assert.match(url, /_locales\/zh_TW\/messages\.json$/);
      return { ok: true, json: async () => bundle };
    }
  });
  try {
    const select = app.$('uiLocale');
    assert.equal(select.querySelector('option[value="zh_TW"]').textContent, '繁體中文');
    assert.equal(select.value, 'auto');

    select.value = 'zh_TW';
    select.dispatchEvent(new app.window.Event('change'));
    await wait();
    assert.equal(app.state.uiLocale, 'zh_TW');
    assert.deepEqual(app.setCalls.at(-1), { uiLocale: 'zh_TW' });
    assert.deepEqual(app.fetchCalls, ['chrome-extension://ongiekgidmkffdhgmjmlnjjgoggojoak/_locales/zh_TW/messages.json']);
    assert.equal(app.window.document.querySelector('[data-i18n="settingsTitle"]').textContent, bundle.settingsTitle.message);
    assert.equal(app.window.document.querySelector('[data-i18n="languageTitle"]').textContent, bundle.languageTitle.message);

    select.value = 'auto';
    select.dispatchEvent(new app.window.Event('change'));
    await wait();
    assert.equal(app.state.uiLocale, 'auto');
    assert.equal(app.window.document.querySelector('[data-i18n="settingsTitle"]').textContent, 'Browser Settings');
  } finally {
    app.dom.window.close();
  }
});

test('invalid stored locale and failing bundle fetch safely fall back to browser language', async () => {
  const invalid = await setup({
    storedLocale: '../../etc/passwd',
    fetchImpl: async () => { throw new Error('must not fetch'); }
  });
  try {
    assert.equal(invalid.$('uiLocale').value, 'auto');
    assert.deepEqual(invalid.fetchCalls, []);
    assert.equal(invalid.window.document.querySelector('[data-i18n="settingsTitle"]').textContent, 'Browser Settings');
  } finally {
    invalid.dom.window.close();
  }

  const failing = await setup({
    storedLocale: 'ko',
    fetchImpl: async () => ({ ok: false, json: async () => ({}) })
  });
  try {
    assert.equal(failing.$('uiLocale').value, 'ko');
    assert.equal(failing.window.document.querySelector('[data-i18n="settingsTitle"]').textContent, 'Browser Settings');
  } finally {
    failing.dom.window.close();
  }
});
