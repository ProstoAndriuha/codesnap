import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectFiles, createZipFromEntries, readZipEntries, sha256File } from './zip-utils.js';

const DISALLOWED_RE = /(^|\/)(node_modules|test|scripts)(\/|$)|Owner-Keys|Pro-Keys|private-key/i;

export function packageChrome({
  sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  outputPath = join(dirname(sourceRoot), 'CodeSnap-Chrome.zip')
} = {}) {
  const distRoot = join(sourceRoot, 'dist');
  if (!existsSync(join(distRoot, 'manifest.json'))) {
    throw new Error('dist/manifest.json missing. Run npm run build first.');
  }
  const sourceManifest = JSON.parse(readFileSync(join(sourceRoot, 'manifest.json'), 'utf8'));
  const distManifest = JSON.parse(readFileSync(join(distRoot, 'manifest.json'), 'utf8'));
  if (distManifest.version !== sourceManifest.version) {
    throw new Error('Run npm run build before packaging.');
  }

  const entries = collectFiles(distRoot);
  createZipFromEntries(entries, outputPath);

  const verified = readZipEntries(outputPath);
  const manifestEntry = verified.find(e => e.name === 'manifest.json');
  if (!manifestEntry) throw new Error('Manifest must be at archive root.');
  for (const entry of verified) {
    if (DISALLOWED_RE.test(entry.name)) {
      throw new Error(`Development or restricted file in release ZIP: ${entry.name}`);
    }
  }

  return {
    outputPath,
    version: sourceManifest.version,
    sha256: sha256File(outputPath),
    entryCount: verified.length
  };
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const result = packageChrome();
  console.log(`Chrome package: ${result.outputPath} (version ${result.version}, ${result.entryCount} files)`);
  console.log(`SHA256: ${result.sha256}`);
}
