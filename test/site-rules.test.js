import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSiteRule, matchesSiteRule, isHostnameBlockedByRules, isOriginBlockedBySiteRules } from '../src/core.js';

test('normalizeSiteRule normalizes origins, wildcards, and invalid values', () => {
  assert.equal(normalizeSiteRule('https://Accounts.Example.com/path?q=1'), 'accounts.example.com');
  assert.equal(normalizeSiteRule('*.sub.Example.com'), 'sub.example.com');
  assert.equal(normalizeSiteRule('.example.com'), 'example.com');
  assert.equal(normalizeSiteRule('example.com:8443/login'), 'example.com');
  assert.equal(normalizeSiteRule('  EXAMPLE.com.  '), 'example.com');
  assert.equal(normalizeSiteRule('not-a-domain'), null);
  assert.equal(normalizeSiteRule('https:///broken'), null);
  assert.equal(normalizeSiteRule(''), null);
});

test('matchesSiteRule matches exact host and subdomains only', () => {
  assert.equal(matchesSiteRule('example.com', 'example.com'), true);
  assert.equal(matchesSiteRule('accounts.example.com', 'example.com'), true);
  assert.equal(matchesSiteRule('deep.accounts.example.com', 'accounts.example.com'), true);
  assert.equal(matchesSiteRule('notexample.com', 'example.com'), false);
  assert.equal(matchesSiteRule('example.org', 'example.com'), false);
  assert.equal(matchesSiteRule('example.com', 'https://example.com/some'), true);
});

test('isHostnameBlockedByRules supports blocklist and allowlist modes', () => {
  const rules = ['example.com', 'https://foo.test'];
  assert.equal(isHostnameBlockedByRules('example.com', rules, 'blocklist'), true);
  assert.equal(isHostnameBlockedByRules('api.example.com', rules, 'blocklist'), true);
  assert.equal(isHostnameBlockedByRules('foo.test', rules, 'blocklist'), true);
  assert.equal(isHostnameBlockedByRules('bar.test', rules, 'blocklist'), false);

  assert.equal(isHostnameBlockedByRules('example.com', rules, 'allowlist'), false);
  assert.equal(isHostnameBlockedByRules('api.example.com', rules, 'allowlist'), false);
  assert.equal(isHostnameBlockedByRules('bar.test', rules, 'allowlist'), true);
  assert.equal(isHostnameBlockedByRules('bar.test', [], 'allowlist'), true);
});

test('isOriginBlockedBySiteRules parses origins and defaults safely', () => {
  assert.equal(isOriginBlockedBySiteRules('https://accounts.example.com/login', ['example.com'], 'blocklist'), true);
  assert.equal(isOriginBlockedBySiteRules('https://safe.test', ['example.com'], 'blocklist'), false);
  assert.equal(isOriginBlockedBySiteRules('https://safe.test', ['safe.test'], 'allowlist'), false);
  assert.equal(isOriginBlockedBySiteRules('https://other.test', ['safe.test'], 'allowlist'), true);
  assert.equal(isOriginBlockedBySiteRules('not-a-url', ['safe.test'], 'allowlist'), true);
});
