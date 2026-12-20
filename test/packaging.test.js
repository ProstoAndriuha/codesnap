import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packageChrome } from '../scripts/package-chrome.js';
import { packageWebStore } from '../scripts/package-webstore.js';
import { packageFirefox } from '../scripts/package-firefox.js';
import { readZipEntries } from '../scripts/zip-utils.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('cross-platform Node.js Chrome, Web Store, and Firefox AMO packagers produce valid, verified ZIPs', () => {
  execFileSync(process.execPath, [resolve(ROOT, 'scripts/build.js')], { cwd: ROOT });
  execFileSync(process.execPath, [resolve(ROOT, 'scripts/build-firefox.js')], { cwd: ROOT });

  const outDir = mkdtempSync(join(tmpdir(), 'codesnap-pkg-test-'));
  try {
    const chromeOut = join(outDir, 'CodeSnap-Chrome.zip');
    const webstoreOut = join(outDir, 'CodeSnap-ChromeWebStore.zip');
    const fxOut = join(outDir, 'CodeSnap-FirefoxAMO.zip');
    const fxSrcOut = join(outDir, 'CodeSnap-FirefoxAMO-Source.zip');

    const chromeRes = packageChrome({ sourceRoot: ROOT, outputPath: chromeOut });
    assert.match(chromeRes.sha256, /^[0-9A-F]{64}$/);
    const chromeEntries = readZipEntries(chromeOut);
    const chromeManifest = JSON.parse(chromeEntries.find(e => e.name === 'manifest.json').data.toString('utf8'));
    assert.ok(chromeManifest.key);

    const webstoreRes = packageWebStore({ sourceRoot: ROOT, outputPath: webstoreOut });
    assert.match(webstoreRes.sha256, /^[0-9A-F]{64}$/);
    const webstoreEntries = readZipEntries(webstoreOut);
    const webstoreManifest = JSON.parse(webstoreEntries.find(e => e.name === 'manifest.json').data.toString('utf8'));
    assert.equal(Object.hasOwn(webstoreManifest, 'key'), false);

    const fxRes = packageFirefox({ sourceRoot: ROOT, outputPath: fxOut, sourceOutputPath: fxSrcOut });
    assert.match(fxRes.sha256, /^[0-9A-F]{64}$/);
    assert.match(fxRes.sourceSha256, /^[0-9A-F]{64}$/);
    const fxEntries = readZipEntries(fxOut);
    const fxNames = new Set(fxEntries.map(e => e.name));
    assert.equal(fxNames.has('manifest.json'), true);
    assert.equal(fxNames.has('src/offscreen.html'), false);
    assert.equal(fxNames.has('src/offscreen.js'), false);
    const fxManifest = JSON.parse(fxEntries.find(e => e.name === 'manifest.json').data.toString('utf8'));
    assert.equal(Object.hasOwn(fxManifest, 'key'), false);
    assert.equal(Object.hasOwn(fxManifest, 'minimum_chrome_version'), false);
    assert.equal(Object.hasOwn(fxManifest, 'oauth2'), false);
    assert.equal(fxManifest.browser_specific_settings.gecko.id, 'codesnap-otp@fundingbotsecret.pp.ua');
    assert.equal(fxManifest.browser_specific_settings.gecko_android.strict_min_version, '142.0');

    const fxSrcEntries = readZipEntries(fxSrcOut);
    const srcNames = new Set(fxSrcEntries.map(e => e.name));
    assert.equal(srcNames.has('package.json'), true);
    assert.equal(srcNames.has('scripts/build-firefox.js'), true);
    assert.equal([...srcNames].some(n => n.startsWith('node_modules/') || n.startsWith('dist')), false);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});
