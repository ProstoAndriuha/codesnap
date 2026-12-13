import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
  encodeBase32,
  parseOtpAuthMigrationUri,
  parseOtpAuthMigrationPayload,
  buildOtpAuthMigrationUri,
  encodeOtpAuthMigrationUri,
  buildOtpAuthMigrationBatchUris,
  buildOtpAuthMigrationUris,
  OTPAUTH_MIGRATION_MAX_QR_URI_LENGTH,
  addTotpAccount,
  exportTotpVault,
  exportTotpMigrationUris,
  setTotpPassphrase,
  lockTotpVault,
  unlockTotpVault
} from '../src/totp.js';
import { encodeQrMatrix, renderQrSvgString } from '../src/qr-generator.js';
import { decodeQrRgba } from '../src/qr-scanner.js';
import { mountAuthenticatorView } from '../src/authenticator.js';
import {
  buildOtpAuthMigrationUri as libBuildOtpAuthMigrationUri,
  renderQrSvgString as libRenderQrSvgString
} from '../lib/index.js';

function makeChromeStorageMock(initialLocal = {}, initialSession = {}) {
  const local = { ...initialLocal };
  const session = { ...initialSession };
  const listeners = [];
  return {
    localData: local,
    sessionData: session,
    storage: {
      local: {
        get: async keys => {
          if (typeof keys === 'string') return { [keys]: local[keys] };
          if (Array.isArray(keys)) return Object.fromEntries(keys.map(k => [k, local[k]]));
          return { ...local };
        },
        set: async obj => {
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: local[k], newValue: v };
          }
          Object.assign(local, obj);
          for (const fn of listeners) fn(changes, 'local');
        }
      },
      session: {
        get: async keys => {
          if (typeof keys === 'string') return { [keys]: session[keys] };
          if (Array.isArray(keys)) return Object.fromEntries(keys.map(k => [k, session[k]]));
          return { ...session };
        },
        set: async obj => Object.assign(session, obj)
      },
      onChanged: {
        addListener(fn) { listeners.push(fn); }
      }
    }
  };
}

function rasterizeQrToRgba(matrix, margin = 4, scale = 4) {
  const size = matrix.size;
  const full = (size + margin * 2) * scale;
  const rgba = new Uint8ClampedArray(full * full * 4);
  rgba.fill(255);
  for (let my = 0; my < size; my++) {
    for (let mx = 0; mx < size; mx++) {
      if (!matrix.modules[my][mx]) continue;
      for (let sy = 0; sy < scale; sy++) {
        const y = (my + margin) * scale + sy;
        for (let sx = 0; sx < scale; sx++) {
          const x = (mx + margin) * scale + sx;
          const idx = (y * full + x) * 4;
          rgba[idx] = 0;
          rgba[idx + 1] = 0;
          rgba[idx + 2] = 0;
          rgba[idx + 3] = 255;
        }
      }
    }
  }
  return { rgba, width: full, height: full };
}

const sampleEntries = [
  { secret: 'JBSWY3DPEHPK3PXP', issuer: 'GitHub', account: 'octocat@example.com', algorithm: 'SHA1', digits: 6, period: 30 },
  { secret: 'GEZDGNBVGY3TQOJQ', issuer: 'Google', account: 'alice@gmail.com', algorithm: 'SHA256', digits: 8, period: 30 },
  { secret: 'JBSWY3DPEHPK3PXP', issuer: 'Café', account: 'user@exämple.com', algorithm: 'SHA512', digits: 6, period: 30 },
  { secret: 'GEZDGNBVGY3TQOJQ', issuer: 'NoAccount', account: '', algorithm: 'SHA1', digits: 6, period: 30 }
];

test('buildOtpAuthMigrationUri encodes Google-schema protobuf (OtpParameters + version/batch fields)', () => {
  const secretRaw = Buffer.from('Hello!\xDE\xAD\xBE\xEF', 'latin1');
  const entry = {
    secret: encodeBase32(secretRaw),
    issuer: 'GitHub',
    account: 'octocat',
    algorithm: 'SHA1',
    digits: 6
  };
  const uri = buildOtpAuthMigrationUri([entry]);
  assert.match(uri, /^otpauth-migration:\/\/offline\?data=/);
  assert.equal(encodeOtpAuthMigrationUri([entry]), uri);
  assert.equal(libBuildOtpAuthMigrationUri([entry]), uri);

  const payload = Buffer.from(decodeURIComponent(new URL(uri).searchParams.get('data')), 'base64');
  const nameBuf = Buffer.from('GitHub:octocat', 'utf8');
  const issuerBuf = Buffer.from('GitHub', 'utf8');
  const otpParam = Buffer.concat([
    Buffer.from([0x0a, secretRaw.length]), secretRaw,
    Buffer.from([0x12, nameBuf.length]), nameBuf,
    Buffer.from([0x1a, issuerBuf.length]), issuerBuf,
    Buffer.from([0x20, 0x01, 0x28, 0x01, 0x30, 0x02])
  ]);
  // MigrationPayload: field 1 = otp_parameters, 2 = version (1),
  // 3 = batch_size (1), 4 = batch_index (0).
  const expected = Buffer.concat([
    Buffer.from([0x0a, otpParam.length]), otpParam,
    Buffer.from([0x10, 0x01, 0x18, 0x01, 0x20, 0x00])
  ]);
  assert.deepEqual(payload, expected);

  const parsed = parseOtpAuthMigrationPayload(uri);
  assert.equal(parsed.version, 1);
  assert.equal(parsed.batchSize, 1);
  assert.equal(parsed.batchIndex, 0);
  assert.equal(parsed.batchId, null);
  assert.equal(parsed.entries[0].secret, entry.secret);
});

test('otpauth-migration encoding round-trips through CodeSnap decoder (algorithms, digits, empty account, unicode)', () => {
  const uri = buildOtpAuthMigrationUri(sampleEntries, { batch_size: 1, batch_index: 0, batch_id: 12345 });
  const payload = parseOtpAuthMigrationPayload(uri);
  assert.equal(payload.batchSize, 1);
  assert.equal(payload.batchIndex, 0);
  assert.equal(payload.batchId, 12345);
  assert.equal(payload.entries.length, sampleEntries.length);

  const decoded = parseOtpAuthMigrationUri(uri);
  assert.deepEqual(
    decoded.map(({ secret, issuer, account, algorithm, digits, period }) => ({ secret, issuer, account, algorithm, digits, period })),
    sampleEntries.map(({ secret, issuer, account, algorithm, digits }) => ({ secret, issuer, account, algorithm, digits, period: 30 }))
  );

  assert.throws(() => buildOtpAuthMigrationUri([]), /TOTP_EMPTY_VAULT/);
  assert.throws(() => buildOtpAuthMigrationUri([{ secret: 'not-base32!' }]), /TOTP_INVALID_SECRET/);
  assert.throws(() => buildOtpAuthMigrationUri([{ secret: 'JBSWY3DP' }, null]), /TOTP_INVALID_SECRET/);
});

test('buildOtpAuthMigrationBatchUris splits by count and by QR-safe length with consistent batch metadata', () => {
  const many = Array.from({ length: 25 }, (_, i) => ({
    secret: 'JBSWY3DPEHPK3PXP',
    issuer: `Issuer${i}`,
    account: `user${i}@example.com`,
    algorithm: 'SHA256',
    digits: 8
  }));

  // Count-based split (length limit disabled): 25 = 10 + 10 + 5.
  const byCount = buildOtpAuthMigrationBatchUris(many, {
    maxEntriesPerBatch: 10,
    maxUriLength: Infinity,
    batchId: 42
  });
  assert.equal(buildOtpAuthMigrationUris(many, { maxEntriesPerBatch: 10, maxUriLength: Infinity, batchId: 42 }).length, 3);
  assert.equal(byCount.length, 3);
  assert.deepEqual(byCount.map(b => b.count), [10, 10, 5]);
  assert.deepEqual(byCount.map(b => b.batchIndex), [0, 1, 2]);
  assert.ok(byCount.every(b => b.batchSize === 3 && b.batchId === 42));

  const reassembled = [];
  for (const batch of byCount) {
    const parsed = parseOtpAuthMigrationPayload(batch.uri);
    assert.equal(parsed.batchSize, 3);
    assert.equal(parsed.batchIndex, batch.batchIndex);
    assert.equal(parsed.batchId, 42);
    assert.equal(parsed.entries.length, batch.count);
    reassembled.push(...parsed.entries);
  }
  assert.deepEqual(reassembled.map(e => e.account), many.map(e => e.account));

  // Default split must keep every URI inside the local QR generator capacity,
  // and each batch must render as <svg> QR and scan back to the same URI.
  const byLength = buildOtpAuthMigrationBatchUris(many, { batchId: 7 });
  assert.ok(byLength.length > 3, '25 entries cannot fit one scannable QR batch');
  for (const batch of byLength) {
    assert.ok(batch.uri.length <= OTPAUTH_MIGRATION_MAX_QR_URI_LENGTH, `batch URI too long: ${batch.uri.length}`);
    assert.equal(batch.batchSize, byLength.length);
    const svg = renderQrSvgString(batch.uri);
    assert.ok(svg.startsWith('<svg ') && svg.includes('<path d="M'));
    assert.equal(libRenderQrSvgString(batch.uri), svg);
    const matrix = encodeQrMatrix(batch.uri);
    const { rgba, width, height } = rasterizeQrToRgba(matrix, 4, 4);
    assert.equal(decodeQrRgba(rgba, width, height), batch.uri);
  }
  const allDecoded = byLength.flatMap(batch => parseOtpAuthMigrationUri(batch.uri));
  assert.equal(allDecoded.length, 25);
  assert.deepEqual(allDecoded.map(e => e.issuer), many.map(e => e.issuer));
});

test('vault migration export requires unlocked vault (PIN) and round-trips stored entries', async () => {
  const prior = globalThis.chrome;
  const mock = makeChromeStorageMock();
  globalThis.chrome = { storage: mock.storage };
  try {
    await assert.rejects(() => exportTotpMigrationUris(), /TOTP_EMPTY_VAULT/);

    await addTotpAccount('otpauth://totp/GitHub:octocat@example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub&algorithm=SHA256&digits=8');
    await addTotpAccount('otpauth://totp/Google:alice@gmail.com?secret=GEZDGNBVGY3TQOJQ&issuer=Google');

    const exported = await exportTotpMigrationUris({ batchId: 9, maxUriLength: Infinity });
    assert.equal(exported.count, 2);
    assert.equal(exported.batchSize, 1);
    assert.equal(exported.batchId, 9);
    assert.equal(exported.batches.length, 1);
    const decoded = parseOtpAuthMigrationUri(exported.batches[0].uri);
    assert.deepEqual(decoded.map(e => [e.issuer, e.account, e.algorithm, e.digits]), [
      ['GitHub', 'octocat@example.com', 'SHA256', 8],
      ['Google', 'alice@gmail.com', 'SHA1', 6]
    ]);

    const txt = await exportTotpVault('migration', { batchId: 11, maxUriLength: Infinity });
    const lines = txt.split('\n').filter(Boolean);
    assert.equal(lines.length, 1);
    assert.equal(parseOtpAuthMigrationUri(lines[0]).length, 2);

    // PIN-protected and locked: no secret QR/URI may be produced.
    await setTotpPassphrase('1234');
    await lockTotpVault();
    await assert.rejects(() => exportTotpMigrationUris(), /TOTP_LOCKED/);
    await assert.rejects(() => exportTotpVault('migration'), /TOTP_LOCKED/);

    await unlockTotpVault('1234');
    const unlocked = await exportTotpMigrationUris({ batchId: 12, maxUriLength: Infinity });
    assert.equal(unlocked.count, 2);
  } finally {
    globalThis.chrome = prior;
  }
});

test('authenticator migration QR export requires explicit confirmation and paginates batches', async () => {
  const batches = buildOtpAuthMigrationBatchUris(sampleEntries.slice(0, 2), {
    maxEntriesPerBatch: 1,
    maxUriLength: Infinity,
    batchId: 5
  });
  assert.equal(batches.length, 2);

  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'chrome-extension://ongiekgidmkffdhgmjmlnjjgoggojoak/src/popup.html',
    runScripts: 'outside-only'
  });
  const prior = { document: globalThis.document, window: globalThis.window, chrome: globalThis.chrome };
  const sentCommands = [];
  let authCtrl;
  try {
    globalThis.document = dom.window.document;
    globalThis.window = dom.window;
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
          if (msg.payload.command === 'export_migration') {
            return { status: 'ok', count: 2, batchSize: batches.length, batchId: 5, batches };
          }
          return { status: 'ok' };
        }
      }
    };

    authCtrl = await mountAuthenticatorView(dom.window.document.getElementById('root'), {
      origin: 'https://github.com',
      initialDrawer: 'import'
    });

    const expBtn = dom.window.document.querySelector('.auth-export-migration-btn');
    assert.ok(expBtn, 'migration QR export button must exist in import/export drawer');

    // 1) Clicking the button only shows the confirmation warning: no vault
    //    export call and no secret QR rendered yet.
    expBtn.click();
    const warnBox = dom.window.document.querySelector('.auth-export-confirm');
    assert.ok(warnBox, 'inline confirmation warning must appear before rendering secret QR');
    assert.match(warnBox.textContent, /QR code contains unencrypted 2FA secret keys/);
    assert.equal(sentCommands.filter(c => c.command === 'export_migration').length, 0);
    assert.equal(dom.window.document.querySelector('.auth-migration-qr-svg'), null);

    // 2) Cancel dismisses without exporting or rendering.
    dom.window.document.querySelector('.auth-export-cancel-btn').click();
    assert.equal(dom.window.document.querySelector('.auth-export-confirm'), null);
    assert.equal(sentCommands.filter(c => c.command === 'export_migration').length, 0);
    assert.equal(dom.window.document.querySelector('.auth-migration-qr-svg'), null);

    // 3) Confirm fetches batches and renders the first paginated <svg> QR.
    expBtn.click();
    dom.window.document.querySelector('.auth-export-confirm-btn').click();
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(sentCommands.filter(c => c.command === 'export_migration').length, 1);
    const svg1 = dom.window.document.querySelector('.auth-migration-qr-svg');
    assert.ok(svg1, 'first migration QR <svg> must render after confirmation');
    assert.ok(svg1.querySelector('path')?.getAttribute('d')?.length > 20);
    assert.match(dom.window.document.querySelector('.auth-migration-qr-counter').textContent, /QR 1 \/ 2/);
    assert.equal(dom.window.document.querySelector('.auth-migration-qr-prev-btn').disabled, true);

    // 4) Next paginates to batch 2, Hide removes the secret QR from the DOM.
    dom.window.document.querySelector('.auth-migration-qr-next-btn').click();
    assert.match(dom.window.document.querySelector('.auth-migration-qr-counter').textContent, /QR 2 \/ 2/);
    assert.equal(dom.window.document.querySelector('.auth-migration-qr-next-btn').disabled, true);
    dom.window.document.querySelector('.auth-migration-qr-hide-btn').click();
    assert.equal(dom.window.document.querySelector('.auth-migration-qr-svg'), null);
  } finally {
    authCtrl?.destroy();
    dom.window.close();
    globalThis.document = prior.document;
    globalThis.window = prior.window;
    globalThis.chrome = prior.chrome;
  }
});

test('locked (PIN) vault shows unlock form instead of migration QR export in authenticator drawer', async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'chrome-extension://ongiekgidmkffdhgmjmlnjjgoggojoak/src/popup.html',
    runScripts: 'outside-only'
  });
  const prior = { document: globalThis.document, window: globalThis.window, chrome: globalThis.chrome };
  let authCtrl;
  try {
    globalThis.document = dom.window.document;
    globalThis.window = dom.window;
    globalThis.chrome = {
      storage: { local: { get: async () => ({}) } },
      runtime: {
        sendMessage: async msg => {
          if (msg.type !== 'TOTP_ACTION') return {};
          if (msg.payload.command === 'list_all') {
            return {
              status: 'ok',
              items: [],
              count: 0,
              vaultLocked: true,
              pinProtected: true,
              clockState: { offsetSeconds: 0, detectedSkewSeconds: null, uncompensatedSkewSeconds: 0 }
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

    assert.equal(dom.window.document.querySelector('.auth-export-migration-btn'), null);
    assert.equal(dom.window.document.querySelector('.auth-migration-qr-svg'), null);
    assert.match(dom.window.document.querySelector('.auth-drawer').textContent, /PIN/);
  } finally {
    authCtrl?.destroy();
    dom.window.close();
    globalThis.document = prior.document;
    globalThis.window = prior.window;
    globalThis.chrome = prior.chrome;
  }
});
