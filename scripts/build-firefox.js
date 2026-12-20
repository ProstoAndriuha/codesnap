import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

const EXCLUDED_SRC_FILES = new Set(['offscreen.html', 'offscreen.js']);

rmSync('dist-firefox', { recursive: true, force: true });
mkdirSync('dist-firefox');
cpSync('src', 'dist-firefox/src', {
  recursive: true,
  filter: src => !EXCLUDED_SRC_FILES.has(basename(src))
});
cpSync('icons', 'dist-firefox/icons', { recursive: true });
cpSync('_locales', 'dist-firefox/_locales', { recursive: true });

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));

// Strip Chrome-only manifest keys that trigger AMO / web-ext lint warnings or errors
delete manifest.minimum_chrome_version;
delete manifest.key;
delete manifest.oauth2;

// Adapt manifest for Firefox Gecko MV3 (Desktop 140+ & Android 142+)
manifest.browser_specific_settings = {
  gecko: {
    id: 'codesnap-otp@fundingbotsecret.pp.ua',
    strict_min_version: '140.0',
    data_collection_permissions: {
      required: ['none']
    }
  },
  gecko_android: {
    strict_min_version: '142.0'
  }
};

// Firefox MV3 uses background.scripts array
manifest.background = {
  scripts: ['src/background.js'],
  type: 'module'
};

// Remove Chrome-only permissions for Firefox if present
manifest.permissions = manifest.permissions.filter(p => p !== 'offscreen');

writeFileSync('dist-firefox/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
console.log('Built dist-firefox/. Manifest adapted for Firefox MV3 (Desktop + Android) and AMO.');
