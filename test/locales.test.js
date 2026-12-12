import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const localesRoot = new URL('../_locales/', import.meta.url);

function extractPlaceholders(entry) {
  const tokens = new Set();
  for (const match of String(entry?.message ?? '').matchAll(/\$[A-Z0-9_]+\$/g)) {
    tokens.add(match[0]);
  }
  return [...tokens].sort();
}

test('all _locales/*/messages.json files match _locales/en/messages.json keys and structure', () => {
  const en = JSON.parse(readFileSync(new URL('en/messages.json', localesRoot), 'utf8'));
  const enKeys = Object.keys(en);
  assert.ok(enKeys.length > 0, 'en/messages.json must not be empty');

  const dirs = readdirSync(localesRoot, { withFileTypes: true }).filter(d => d.isDirectory());
  assert.ok(dirs.some(d => d.name === 'en'));

  for (const dir of dirs) {
    const fileUrl = new URL(`${dir.name}/messages.json`, localesRoot);
    const data = JSON.parse(readFileSync(fileUrl, 'utf8'));
    assert.equal(typeof data, 'object', `${dir.name}/messages.json must be a JSON object`);

    const extraKeys = Object.keys(data).filter(key => !Object.hasOwn(en, key));
    assert.equal(extraKeys.length, 0, `${dir.name}/messages.json has unexpected keys: ${extraKeys.join(', ')}`);

    for (const key of enKeys) {
      assert.ok(Object.hasOwn(data, key), `${dir.name}/messages.json is missing key "${key}"`);
      assert.equal(typeof data[key]?.message, 'string', `${dir.name}/${key}.message must be a string`);
      assert.ok(data[key].message.trim().length > 0, `${dir.name}/${key}.message must not be empty`);
      assert.deepEqual(
        extractPlaceholders(data[key]),
        extractPlaceholders(en[key]),
        `${dir.name}/${key} placeholder tokens must match en`
      );
    }
  }
});
