import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectFiles, createZipFromEntries, readZipEntries, sha256File } from './zip-utils.js';

const DISALLOWED_AMO_RE = /(^|\/)(node_modules|test|scripts)(\/|$)|(^|\/)src\/offscreen\.(html|js)$|Owner-Keys|Pro-Keys|private-key/i;

export function validateFirefoxDist(distRoot, sourceManifest = null) {
  const manifestPath = join(distRoot, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error('dist-firefox/manifest.json missing. Run npm run build:firefox first.');
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (sourceManifest && manifest.version !== sourceManifest.version) {
    throw new Error('Run npm run build:firefox before packaging for Firefox AMO.');
  }
  if (manifest.manifest_version !== 3) {
    throw new Error('Firefox manifest must use manifest_version 3.');
  }
  for (const forbidden of ['key', 'minimum_chrome_version', 'oauth2']) {
    if (Object.hasOwn(manifest, forbidden)) {
      throw new Error(`Firefox AMO manifest must not contain Chrome-only key "${forbidden}".`);
    }
  }
  if (Array.isArray(manifest.permissions) && manifest.permissions.includes('offscreen')) {
    throw new Error('Firefox AMO manifest must not request "offscreen" permission.');
  }
  if (!Array.isArray(manifest.background?.scripts) || !manifest.background.scripts.includes('src/background.js')) {
    throw new Error('Firefox MV3 manifest must declare background.scripts with src/background.js.');
  }
  if (Object.hasOwn(manifest.background, 'service_worker')) {
    throw new Error('Firefox MV3 manifest must not declare background.service_worker.');
  }
  const gecko = manifest.browser_specific_settings?.gecko;
  if (!gecko?.id || !gecko?.strict_min_version) {
    throw new Error('Firefox manifest must declare browser_specific_settings.gecko.id and strict_min_version.');
  }
  if (!Array.isArray(gecko.data_collection_permissions?.required) || !gecko.data_collection_permissions.required.includes('none')) {
    throw new Error('Firefox AMO manifest must declare browser_specific_settings.gecko.data_collection_permissions.required = ["none"].');
  }
  if (!manifest.browser_specific_settings?.gecko_android?.strict_min_version) {
    throw new Error('Firefox manifest must declare browser_specific_settings.gecko_android.strict_min_version.');
  }

  // Verify every referenced asset exists in dist-firefox
  const referencedFiles = [
    ...(manifest.background.scripts ?? []),
    ...Object.values(manifest.icons ?? {}),
    ...(manifest.action?.default_popup ? [manifest.action.default_popup] : []),
    ...Object.values(manifest.action?.default_icon ?? {}),
    ...(manifest.content_scripts ?? []).flatMap(cs => [...(cs.js ?? []), ...(cs.css ?? [])])
  ];
  for (const rel of referencedFiles) {
    if (!existsSync(join(distRoot, rel))) {
      throw new Error(`Referenced manifest file missing in dist-firefox/: ${rel}`);
    }
  }

  const entries = collectFiles(distRoot);
  for (const entry of entries) {
    if (DISALLOWED_AMO_RE.test(entry.name)) {
      throw new Error(`Disallowed file in Firefox AMO bundle: ${entry.name}`);
    }
  }

  return { manifest, entries };
}

function collectSourceArchiveEntries(sourceRoot) {
  const entries = [];
  const topFiles = [
    'package.json',
    'package-lock.json',
    'manifest.json',
    'README.md',
    'LICENSE',
    'CHANGELOG.md',
    'CONTRIBUTING.md'
  ];
  for (const file of topFiles) {
    const full = join(sourceRoot, file);
    if (existsSync(full)) entries.push({ name: file, data: readFileSync(full) });
  }
  for (const dir of ['src', 'icons', '_locales']) {
    const full = join(sourceRoot, dir);
    if (existsSync(full)) entries.push(...collectFiles(full, { prefix: `${dir}/` }));
  }
  for (const script of ['build-firefox.js', 'package-firefox.js', 'zip-utils.js', 'lint.js']) {
    const full = join(sourceRoot, 'scripts', script);
    if (existsSync(full)) entries.push({ name: `scripts/${script}`, data: readFileSync(full) });
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

export function packageFirefox({
  sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  outputPath = join(dirname(sourceRoot), 'CodeSnap-FirefoxAMO.zip'),
  sourceOutputPath = join(dirname(sourceRoot), 'CodeSnap-FirefoxAMO-Source.zip'),
  validateOnly = false
} = {}) {
  const distRoot = join(sourceRoot, 'dist-firefox');
  const sourceManifest = JSON.parse(readFileSync(join(sourceRoot, 'manifest.json'), 'utf8'));
  const { manifest, entries } = validateFirefoxDist(distRoot, sourceManifest);

  if (validateOnly) {
    return { valid: true, version: manifest.version, entryCount: entries.length };
  }

  createZipFromEntries(entries, outputPath);
  const verified = readZipEntries(outputPath);
  const manifestEntry = verified.find(e => e.name === 'manifest.json');
  if (!manifestEntry) throw new Error('Manifest must be at Firefox AMO archive root.');
  for (const entry of verified) {
    if (DISALLOWED_AMO_RE.test(entry.name)) {
      throw new Error(`Disallowed file in Firefox AMO ZIP: ${entry.name}`);
    }
  }

  const sourceEntries = collectSourceArchiveEntries(sourceRoot);
  createZipFromEntries(sourceEntries, sourceOutputPath);
  const verifiedSource = readZipEntries(sourceOutputPath);

  return {
    outputPath,
    sourceOutputPath,
    version: manifest.version,
    sha256: sha256File(outputPath),
    sourceSha256: sha256File(sourceOutputPath),
    entryCount: verified.length,
    sourceEntryCount: verifiedSource.length
  };
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const validateOnly = process.argv.includes('--validate-only');
  const result = packageFirefox({ validateOnly });
  if (validateOnly) {
    console.log(`Firefox AMO validation passed (version ${result.version}, ${result.entryCount} files).`);
  } else {
    console.log(`Firefox AMO package: ${result.outputPath} (version ${result.version}, ${result.entryCount} files)`);
    console.log(`SHA256: ${result.sha256}`);
    console.log(`Firefox AMO source archive: ${result.sourceOutputPath} (${result.sourceEntryCount} files)`);
    console.log(`Source SHA256: ${result.sourceSha256}`);
  }
}
