import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountAuthenticatorView } from '../src/authenticator.js';

test('2FA export requires inline confirmation warning before downloading plaintext secrets', async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'chrome-extension://ongiekgidmkffdhgmjmlnjjgoggojoak/src/popup.html',
    runScripts: 'outside-only'
  });

  const prior = {
    document: globalThis.document,
    window: globalThis.window,
    chrome: globalThis.chrome,
    Blob: globalThis.Blob,
    URL: globalThis.URL
  };

  const sentCommands = [];
  const downloads = [];
  const origCreateElement = dom.window.document.createElement.bind(dom.window.document);
  dom.window.document.createElement = tagName => {
    const el = origCreateElement(tagName);
    if (String(tagName).toLowerCase() === 'a') {
      el.click = () => {
        downloads.push({ filename: el.download, href: el.href });
      };
    }
    return el;
  };

  let authCtrl;
  try {
    globalThis.document = dom.window.document;
    globalThis.window = dom.window;
    globalThis.URL = {
      createObjectURL: blob => `blob:mock-${blob.size}`,
      revokeObjectURL: () => {}
    };
    globalThis.chrome = {
      storage: { local: { get: async () => ({}) } },
      runtime: {
        sendMessage: async msg => {
          if (msg.type !== 'TOTP_ACTION') return {};
          sentCommands.push(msg.payload);
          if (msg.payload.command === 'list_all') {
            return {
              status: 'ok',
              items: [],
              count: 0,
              vaultLocked: false,
              clockState: { offsetSeconds: 0, detectedSkewSeconds: null, uncompensatedSkewSeconds: 0 }
            };
          }
          if (msg.payload.command === 'export') {
            return {
              status: 'ok',
              data: msg.payload.format === 'json' ? '{"format":"codesnap-totp"}' : 'otpauth://totp/Test'
            };
          }
          return { status: 'ok' };
        }
      }
    };

    authCtrl = await mountAuthenticatorView(dom.window.document.getElementById('root'), {
      origin: 'https://github.com',
      initialDrawer: 'import'
    });

    const buttons = [...dom.window.document.querySelectorAll('.auth-export-row button')];
    const expTxt = buttons.find(btn => btn.textContent.includes('.txt'));
    const expJson = buttons.find(btn => btn.textContent.includes('.json'));
    assert.ok(expTxt && expJson, 'Expected both .txt and .json export buttons');

    // 1) Clicking .txt shows warning inline and does NOT export or download immediately
    expTxt.click();
    const warnBox = dom.window.document.querySelector('.auth-export-confirm');
    assert.ok(warnBox, 'Inline export confirmation warning must appear');
    assert.match(warnBox.textContent, /This file contains unencrypted 2FA secret keys — store it securely/);
    assert.equal(sentCommands.filter(c => c.command === 'export').length, 0);
    assert.equal(downloads.length, 0);

    // 2) Clicking Cancel dismisses warning without exporting or downloading
    dom.window.document.querySelector('.auth-export-cancel-btn').click();
    assert.equal(dom.window.document.querySelector('.auth-export-confirm'), null);
    assert.equal(sentCommands.filter(c => c.command === 'export').length, 0);
    assert.equal(downloads.length, 0);

    // 3) Clicking .json then confirming exports JSON and triggers download
    expJson.click();
    const confirmBtn = dom.window.document.querySelector('.auth-export-confirm-btn');
    assert.ok(confirmBtn);
    assert.match(confirmBtn.textContent, /\.json/);
    confirmBtn.click();
    await new Promise(resolve => setTimeout(resolve, 25));

    const exportCalls = sentCommands.filter(c => c.command === 'export');
    assert.equal(exportCalls.length, 1);
    assert.equal(exportCalls[0].format, 'json');
    assert.equal(downloads.length, 1);
    assert.equal(downloads[0].filename, 'codesnap-2fa-backup.json');
    assert.equal(dom.window.document.querySelector('.auth-export-confirm'), null);
  } finally {
    authCtrl?.destroy();
    dom.window.close();
    globalThis.document = prior.document;
    globalThis.window = prior.window;
    globalThis.chrome = prior.chrome;
    globalThis.Blob = prior.Blob;
    globalThis.URL = prior.URL;
  }
});
