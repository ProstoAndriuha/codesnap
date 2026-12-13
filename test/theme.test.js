import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import {
  THEME_STORAGE_KEY,
  normalizeThemePreference,
  resolveTheme,
  initTheme
} from '../src/theme.js';
import { mountAuthenticatorView } from '../src/authenticator.js';
import { renderQrSvgString } from '../src/qr-generator.js';

const css = readFileSync(new URL('../src/popup.css', import.meta.url), 'utf8');
const popupHtml = readFileSync(new URL('../src/popup.html', import.meta.url), 'utf8');
const authenticatorHtml = readFileSync(new URL('../src/authenticator.html', import.meta.url), 'utf8');

function parseVars(block) {
  const vars = {};
  for (const match of block.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})\b/g)) {
    const hex = match[2].length === 4 ? `#${[...match[2].slice(1)].map(c => c + c).join('')}` : match[2];
    vars[match[1]] = hex;
  }
  return vars;
}

function luminance(hex) {
  const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const linear = channels.map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(fgHex, bgHex) {
  const a = luminance(fgHex);
  const b = luminance(bgHex);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function ruleBody(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\{([^}]*)\\}`));
  assert.ok(match, `missing CSS rule for ${selector}`);
  return match[1];
}

class FakeMediaQueryList {
  constructor(matches) {
    this.matches = matches;
    this.listeners = new Set();
  }
  addEventListener(_type, fn) { this.listeners.add(fn); }
  removeEventListener(_type, fn) { this.listeners.delete(fn); }
  addListener(fn) { this.listeners.add(fn); }
  removeListener(fn) { this.listeners.delete(fn); }
  setMatches(matches) {
    this.matches = matches;
    for (const fn of [...this.listeners]) fn({ matches });
  }
}

function makeChromeMock(initial = {}) {
  const data = { ...initial };
  const listeners = new Set();
  const chrome = {
    storage: {
      local: {
        get: async keys => {
          if (typeof keys === 'string') return { [keys]: data[keys] };
          if (Array.isArray(keys)) return Object.fromEntries(keys.map(k => [k, data[k]]));
          return { ...data };
        },
        set: async obj => {
          Object.assign(data, obj);
          for (const fn of [...listeners]) fn({ [THEME_STORAGE_KEY]: { newValue: obj[THEME_STORAGE_KEY] } }, 'local');
        }
      },
      onChanged: {
        addListener: fn => listeners.add(fn),
        removeListener: fn => listeners.delete(fn)
      }
    },
    runtime: { sendMessage: async () => ({ status: 'ok' }) }
  };
  return { chrome, data, listeners };
}

test('theme preference normalization and resolution follow system by default', () => {
  assert.equal(normalizeThemePreference('dark'), 'dark');
  assert.equal(normalizeThemePreference('light'), 'light');
  assert.equal(normalizeThemePreference('system'), 'system');
  assert.equal(normalizeThemePreference('neon'), 'system');
  assert.equal(normalizeThemePreference(undefined), 'system');
  assert.equal(normalizeThemePreference(null), 'system');

  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');
  assert.equal(resolveTheme('dark', false), 'dark');
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme(undefined, true), 'dark');
});

test('popup.css defines light/dark CSS variables with AA contrast for codes, timers, warnings and buttons', () => {
  assert.match(css, /@media \(prefers-color-scheme: dark\)/);
  assert.match(css, /:root\[data-theme="dark"\]/);
  assert.match(css, /color-scheme:dark/);
  assert.match(css, /color-scheme:light/);

  const lightVars = parseVars(css.match(/:root\{([^}]*)\}/)[1]);
  const darkVars = parseVars(css.match(/:root\[data-theme="dark"\]\{([^}]*)\}/)[1]);
  for (const vars of [lightVars, darkVars]) {
    for (const name of ['--bg', '--surface', '--text', '--muted', '--accent-text', '--tile-code']) {
      assert.match(vars[name] ?? '', /^#[0-9a-f]{6}$/i, `${name} must be defined in both themes`);
    }
  }
  assert.notEqual(lightVars['--bg'], darkVars['--bg']);
  assert.notEqual(lightVars['--surface'], darkVars['--surface']);

  const pairs = [
    ['--text', '--bg'],
    ['--text', '--surface'],
    ['--text-2', '--surface-3'],
    ['--text-3', '--surface'],
    ['--muted', '--surface'],
    ['--muted', '--bg'],
    ['--link', '--surface'],
    ['--link', '--accent-bg'],
    ['--accent-text', '--accent-bg'],
    ['--accent-text', '--accent-bg-hover'],
    ['--accent-text', '--surface-2'],
    ['--badge-text', '--accent-bg'],
    ['--success-text', '--success-bg'],
    ['--warning-text', '--warning-bg'],
    ['--danger-text', '--danger-bg'],
    ['--expiring-text', '--expiring-bg'],
    ['--tile-code', '--surface'],
    ['--match-text', '--match-bg'],
    ['--match-exact-text', '--match-exact-bg'],
    ['--mini-pro-text', '--mini-pro-bg']
  ];
  for (const [theme, vars] of [['light', lightVars], ['dark', darkVars]]) {
    for (const [fg, bg] of pairs) {
      const ratio = contrast(vars[fg], vars[bg]);
      assert.ok(ratio >= 4.5, `${theme} ${fg} on ${bg} contrast ${ratio.toFixed(2)} must be >= 4.5`);
    }
  }

  // Codes, timers, warnings, buttons and the authenticator pie key off variables, not fixed light colors.
  assert.match(ruleBody('.result .code-button'), /var\(--accent-text\)/);
  assert.match(ruleBody('.auth-tile-code'), /var\(--tile-code\)/);
  assert.match(ruleBody('.totp-sec.expiring'), /var\(--expiring-text\)/);
  assert.match(ruleBody('.phishing-banner'), /var\(--danger-text\)/);
  assert.match(ruleBody('.totp-status.err'), /var\(--danger-text\)/);
  assert.match(ruleBody('.totp-progress-bar'), /var\(--accent-bar\)/);
  assert.match(ruleBody('.auth-pie-fg'), /var\(--pie-fg\)/);
  assert.match(ruleBody('.auth-export-confirm'), /var\(--warning-text\)/);
  assert.match(ruleBody('.card'), /var\(--surface\)/);

  // The transfer QR code itself must stay black-on-white in both themes so phone cameras can scan it.
  assert.match(ruleBody('.auth-qr-svg'), /background:#fff/);
  assert.match(renderQrSvgString('otpauth://totp/Test?secret=JBSWY3DPEHPK3PXP'), /fill="#ffffff"/);
});

test('popup and standalone authenticator HTML load the pre-paint theme bootstrap and expose a theme selector', () => {
  for (const [name, html] of [['popup', popupHtml], ['authenticator', authenticatorHtml]]) {
    const initIdx = html.indexOf('theme-init.js');
    const cssIdx = html.indexOf('popup.css');
    assert.ok(initIdx > 0 && cssIdx > initIdx, `${name}.html must load theme-init.js before popup.css`);
  }
  assert.match(popupHtml, /id="themeSelect"[^>]*data-theme-select/);
  for (const value of ['system', 'light', 'dark']) {
    assert.match(popupHtml, new RegExp(`<option value="${value}"`));
  }
  const popupJs = readFileSync(new URL('../src/popup.js', import.meta.url), 'utf8');
  assert.match(popupJs, /from '[^']*theme\.js'|import\('\.\/theme\.js'\)/);
  assert.match(popupJs, /\[data-theme-select\]/);
});

test('initTheme persists the preference, follows system changes only in System mode, and syncs selects and windows', async () => {
  const priorChrome = globalThis.chrome;
  const mock = makeChromeMock({ [THEME_STORAGE_KEY]: 'dark' });
  globalThis.chrome = mock.chrome;

  const dom = new JSDOM(popupHtml, { url: 'https://example.invalid/src/popup.html', runScripts: 'outside-only' });
  const { window } = dom;
  const doc = window.document;
  const media = new FakeMediaQueryList(false);
  window.matchMedia = () => media;
  const select = doc.getElementById('themeSelect');
  assert.ok(select, 'popup Settings must contain #themeSelect');

  let handle;
  try {
    handle = initTheme({ doc, win: window, selects: [select] });
    await handle.ready;
    // Stored Dark wins over a light system preference and reaches the select.
    assert.equal(handle.getPreference(), 'dark');
    assert.equal(doc.documentElement.dataset.theme, 'dark');
    assert.equal(doc.documentElement.dataset.themePreference, 'dark');
    assert.equal(doc.documentElement.style.colorScheme, 'dark');
    assert.equal(select.value, 'dark');
    assert.equal(window.localStorage.getItem('codesnap-theme'), 'dark');

    // Changing the Settings select persists to chrome.storage.local and applies immediately.
    select.value = 'light';
    select.dispatchEvent(new window.Event('change'));
    await new Promise(r => setTimeout(r, 10));
    assert.equal(mock.data[THEME_STORAGE_KEY], 'light');
    assert.equal(doc.documentElement.dataset.theme, 'light');

    // An external storage change (e.g. from the standalone window) syncs this document too.
    await mock.chrome.storage.local.set({ [THEME_STORAGE_KEY]: 'dark' });
    assert.equal(doc.documentElement.dataset.theme, 'dark');
    assert.equal(select.value, 'dark');

    // System mode follows the OS; explicit modes do not.
    await handle.setPreference('system');
    assert.equal(doc.documentElement.dataset.theme, 'light');
    media.setMatches(true);
    assert.equal(doc.documentElement.dataset.theme, 'dark');
    await handle.setPreference('light');
    media.setMatches(false);
    assert.equal(doc.documentElement.dataset.theme, 'light');
    media.setMatches(true);
    assert.equal(doc.documentElement.dataset.theme, 'light');
  } finally {
    handle?.destroy();
    dom.window.close();
    globalThis.chrome = priorChrome;
  }
});

test('theme preference persists across reopen (new document, same storage) and invalid values fall back to System', async () => {
  const priorChrome = globalThis.chrome;
  const mock = makeChromeMock({ [THEME_STORAGE_KEY]: 'dark' });
  globalThis.chrome = mock.chrome;
  const openDoc = () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.invalid/' });
    dom.window.matchMedia = () => new FakeMediaQueryList(false);
    return dom;
  };

  let first;
  let second;
  const dom1 = openDoc();
  const dom2 = openDoc();
  const dom3 = openDoc();
  try {
    first = initTheme({ doc: dom1.window.document, win: dom1.window });
    await first.ready;
    assert.equal(dom1.window.document.documentElement.dataset.theme, 'dark');
    first.destroy();

    second = initTheme({ doc: dom2.window.document, win: dom2.window });
    await second.ready;
    assert.equal(second.getPreference(), 'dark');
    assert.equal(dom2.window.document.documentElement.dataset.theme, 'dark');
    second.destroy();

    mock.data[THEME_STORAGE_KEY] = 'neon';
    const third = initTheme({ doc: dom3.window.document, win: dom3.window });
    await third.ready;
    assert.equal(third.getPreference(), 'system');
    assert.equal(dom3.window.document.documentElement.dataset.theme, 'light');
    third.destroy();
  } finally {
    first?.destroy();
    second?.destroy();
    dom1.window.close();
    dom2.window.close();
    dom3.window.close();
    globalThis.chrome = priorChrome;
  }
});

test('standalone authenticator view applies the stored theme and its toolbar selector persists changes', async () => {
  const prior = { document: globalThis.document, window: globalThis.window, chrome: globalThis.chrome };
  const mock = makeChromeMock({ [THEME_STORAGE_KEY]: 'dark' });
  const dom = new JSDOM('<!doctype html><html><body><main id="standaloneAuthRoot"></main></body></html>', {
    url: 'https://example.invalid/src/authenticator.html',
    runScripts: 'outside-only'
  });
  const media = new FakeMediaQueryList(false);
  dom.window.matchMedia = () => media;

  let authCtrl;
  try {
    globalThis.document = dom.window.document;
    globalThis.window = dom.window;
    globalThis.chrome = {
      ...mock.chrome,
      runtime: {
        sendMessage: async msg => {
          if (msg.type !== 'TOTP_ACTION') return {};
          if (msg.payload.command === 'list_all') {
            return { status: 'ok', items: [], count: 0, vaultLocked: false, clockState: { offsetSeconds: 0, detectedSkewSeconds: null, uncompensatedSkewSeconds: 0 } };
          }
          return { status: 'ok' };
        }
      }
    };

    authCtrl = await mountAuthenticatorView(dom.window.document.getElementById('standaloneAuthRoot'), { origin: 'https://example.com' });
    await new Promise(r => setTimeout(r, 25));

    assert.equal(dom.window.document.documentElement.dataset.theme, 'dark');
    const select = dom.window.document.querySelector('.auth-theme-select');
    assert.ok(select, 'authenticator toolbar must contain a theme selector');
    assert.deepEqual([...select.options].map(o => o.value), ['system', 'light', 'dark']);
    assert.equal(select.value, 'dark');

    select.value = 'light';
    select.dispatchEvent(new dom.window.Event('change'));
    await new Promise(r => setTimeout(r, 10));
    assert.equal(mock.data[THEME_STORAGE_KEY], 'light');
    assert.equal(dom.window.document.documentElement.dataset.theme, 'light');
  } finally {
    authCtrl?.destroy();
    dom.window.close();
    globalThis.document = prior.document;
    globalThis.window = prior.window;
    globalThis.chrome = prior.chrome;
  }
});
