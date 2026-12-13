import { importBackground } from './content-harness.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

test('Firefox build manifest declares gecko_android support for Firefox for Android 142+', () => {
  execFileSync(process.execPath, ['scripts/build-firefox.js'], { cwd: new URL('..', import.meta.url), stdio: 'ignore' });
  const manifest = JSON.parse(readFileSync(new URL('../dist-firefox/manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.browser_specific_settings.gecko_android.strict_min_version, '142.0');
  assert.ok(manifest.browser_specific_settings.gecko.id);
  assert.equal(typeof manifest.browser_specific_settings.gecko.strict_min_version, 'string');
  assert.deepEqual(manifest.background.scripts, ['src/background.js']);
  assert.equal(manifest.permissions.includes('offscreen'), false);
});

test('popup and authenticator CSS keep the UI usable on narrow mobile viewports', () => {
  const css = readFileSync(new URL('../src/popup.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(max-width:420px\)/);
  assert.match(css, /body\{width:100%;max-width:100vw/, 'popup should not force a 366px width on phones');
  assert.match(css, /\.mode-tab\{min-height:40px/, 'mode tabs should meet touch target height');
  assert.match(css, /\.auth-qr-svg\{max-width:100%;height:auto\}/, 'QR export should scale down on phones');
});

test('background starts on Firefox for Android where setAccessLevel, contextMenus and commands are missing', async () => {
  const prior = { chrome: globalThis.chrome, setInterval: globalThis.setInterval };
  let listener;
  globalThis.setInterval = () => 1;
  globalThis.chrome = {
    runtime: {
      id: 'codesnap-otp@fundingbotsecret.pp.ua',
      onMessage: { addListener(fn) { listener = fn; } },
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} }
    },
    storage: {
      local: { get: async () => ({}), set: async () => {} },
      session: { get: async () => ({}), set: async () => {} }
    },
    tabs: {
      query: async () => [],
      get: async () => null,
      sendMessage: async () => null,
      onRemoved: { addListener() {} },
      onUpdated: { addListener() {} }
    }
  };
  try {
    await importBackground(`../src/background.js?android=${Math.random()}`);
    assert.equal(typeof listener, 'function');
  } finally {
    Object.assign(globalThis, prior);
  }
});
