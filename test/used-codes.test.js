import { importBackground } from './content-harness.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  rankCandidates,
  usedCodeKey,
  normalizeUsedCodes,
  pruneUsedCodes,
  isCodeUsed,
  markCodeUsed,
  markCandidateUsed,
  USED_CODES_MAX
} from '../src/core.js';

const binanceOpts = now => ({ siteId: 'binance', origin: 'https://www.binance.com', now });
// The older mail scores far higher (exact Binance sender) than the newer
// third-party one, so without used-code tracking the older code always wins.
const olderHighScore = now => ({
  id: 'mail-1',
  timestamp: now - 60_000,
  from: 'Binance <codes@binance.com>',
  subject: 'Binance verification code',
  body: 'Your verification code is 483921'
});
const newerLowScore = now => ({
  id: 'mail-2',
  timestamp: now - 10_000,
  from: 'codes@mailer.test',
  subject: 'Login',
  body: 'Binance: Your email verification code is 847291'
});

test('usedCodeKey and mark/is helpers key codes by messageId + code pair', () => {
  const now = Date.now();
  assert.equal(usedCodeKey('mail-1', '483921'), 'mail-1:483921');
  assert.equal(usedCodeKey('', '483921'), null);
  assert.equal(usedCodeKey('mail-1', ''), null);
  assert.equal(usedCodeKey(null, null), null);

  const used = markCodeUsed(null, 'mail-1', '483921', { now, ttlSeconds: 180 });
  assert.equal(isCodeUsed(used, 'mail-1', '483921', now), true);
  // Same code string on a different message is a different pair.
  assert.equal(isCodeUsed(used, 'mail-2', '483921', now), false);
  assert.equal(isCodeUsed(used, 'mail-1', '847291', now), false);
  // Plain key sets and stored records are accepted too.
  assert.equal(isCodeUsed(new Set(['mail-1:483921']), 'mail-1', '483921', now), true);
  assert.equal(isCodeUsed({ 'mail-1:483921': now + 60_000 }, 'mail-1', '483921', now), true);
});

test('used codes expire with their TTL and the set stays bounded', () => {
  const now = Date.now();
  const used = markCodeUsed(null, 'mail-1', '483921', { now, ttlSeconds: 60 });
  assert.equal(isCodeUsed(used, 'mail-1', '483921', now + 59_000), true);
  assert.equal(isCodeUsed(used, 'mail-1', '483921', now + 61_000), false);
  assert.equal(pruneUsedCodes(used, now + 61_000).size, 0);
  // An already-expired stored entry never counts as used.
  assert.equal(isCodeUsed(new Map([['mail-1:483921', now - 1]]), 'mail-1', '483921', now), false);

  const many = new Map();
  for (let i = 0; i < USED_CODES_MAX + 50; i++) many.set(`mail-${i}:${100000 + i}`, now + i * 1000);
  const pruned = normalizeUsedCodes(many, now);
  assert.equal(pruned.size, USED_CODES_MAX);
  assert.equal(pruned.has('mail-0:100000'), false);
  assert.equal(pruned.has(`mail-${USED_CODES_MAX + 49}:${100000 + USED_CODES_MAX + 49}`), true);
});

test('markCandidateUsed expires at the candidate freshness deadline', () => {
  const now = Date.now();
  const candidate = { id: 'mail-1', code: '483921', timestamp: now - 60_000, lifetimeSeconds: 180, from: 'codes@binance.com' };
  const used = markCandidateUsed(null, candidate, { now });
  assert.equal(used.get('mail-1:483921'), candidate.timestamp + 180_000);
  assert.equal(isCodeUsed(used, 'mail-1', '483921', now + 119_000), true);
  assert.equal(isCodeUsed(used, 'mail-1', '483921', now + 121_000), false);
});

test('resend: a newer unused code beats a previously used higher-scored code', () => {
  const now = Date.now();
  const messages = [olderHighScore(now), newerLowScore(now)];
  const baseline = rankCandidates(messages, binanceOpts(now));
  assert.equal(baseline.status, 'found');
  assert.equal(baseline.candidate.code, '483921');

  const used = markCandidateUsed(null, { ...olderHighScore(now), code: '483921', lifetimeSeconds: 180 }, { now });
  const ranked = rankCandidates(messages, { ...binanceOpts(now), usedCodes: used });
  assert.equal(ranked.status, 'found');
  assert.equal(ranked.candidate.code, '847291');
  assert.equal(ranked.candidate.id, 'mail-2');
  assert.equal(ranked.candidate.used, false);
});

test('a used code is never hidden when no newer unused code exists', () => {
  const now = Date.now();
  const used = markCandidateUsed(null, { ...olderHighScore(now), code: '483921', lifetimeSeconds: 180 }, { now });
  const only = rankCandidates([olderHighScore(now)], { ...binanceOpts(now), usedCodes: used });
  assert.equal(only.status, 'found');
  assert.equal(only.candidate.code, '483921');
  assert.equal(only.candidate.used, true);

  // Used newest code with only an older unused code available: the used code
  // stays primary (flagged) instead of being replaced by the older mail.
  const newerUsed = markCandidateUsed(null, { ...olderHighScore(now), timestamp: now - 10_000, code: '483921', lifetimeSeconds: 180 }, { now });
  const olderUnused = { ...newerLowScore(now), timestamp: now - 60_000 };
  const newest = { ...olderHighScore(now), timestamp: now - 10_000 };
  const ranked = rankCandidates([olderUnused, newest], { ...binanceOpts(now), usedCodes: newerUsed });
  assert.equal(ranked.status, 'found');
  assert.equal(ranked.candidate.code, '483921');
  assert.equal(ranked.candidate.used, true);
});

test('duplicate same-time codes: marking one used resolves the ambiguity', () => {
  const now = Date.now();
  const mail = code => ({ id: code, timestamp: now - 1000, from: 'codes@example.com', subject: 'Example verification code', body: `Your verification code is ${code}` });
  const opts = { siteId: 'generic', origin: 'https://example.com', now };
  assert.equal(rankCandidates([mail('483921'), mail('847291')], opts).status, 'ambiguous');

  const used = markCodeUsed(null, '483921', '483921', { now });
  const ranked = rankCandidates([mail('483921'), mail('847291')], { ...opts, usedCodes: used });
  assert.equal(ranked.status, 'found');
  assert.equal(ranked.candidate.code, '847291');
  assert.equal(ranked.candidate.used, false);
});

test('duplicate code strings on different messages are tracked per message', () => {
  const now = Date.now();
  const first = { id: 'mail-1', timestamp: now - 60_000, from: 'Binance <codes@binance.com>', subject: 'Binance verification code', body: 'Your verification code is 483921' };
  const second = { id: 'mail-2', timestamp: now - 10_000, from: 'codes@mailer.test', subject: 'Login', body: 'Binance: Your email verification code is 483921' };
  const used = markCodeUsed(null, 'mail-1', '483921', { now });
  const ranked = rankCandidates([first, second], { ...binanceOpts(now), usedCodes: used });
  assert.equal(ranked.status, 'found');
  assert.equal(ranked.candidate.id, 'mail-2');
  assert.equal(ranked.candidate.used, false);
});

test('messages without an id fall back to a sender + timestamp key', () => {
  const now = Date.now();
  const timestamp = now - 1000;
  const mail = code => ({ timestamp, from: 'codes@example.com', subject: 'Example verification code', body: `Your verification code is ${code}` });
  const opts = { siteId: 'generic', origin: 'https://example.com', now };
  const used = markCandidateUsed(null, { from: 'codes@example.com', timestamp, code: '483921', lifetimeSeconds: 180 }, { now });
  assert.deepEqual([...used.keys()], [`codes@example.com@${timestamp}:483921`]);
  const ranked = rankCandidates([mail('483921'), mail('847291')], { ...opts, usedCodes: used });
  assert.equal(ranked.status, 'found');
  assert.equal(ranked.candidate.code, '847291');
});

test('expired used entries do not demote a candidate', () => {
  const now = Date.now();
  const expired = new Map([[usedCodeKey('mail-1', '483921'), now - 1]]);
  const ranked = rankCandidates([olderHighScore(now), newerLowScore(now)], { ...binanceOpts(now), usedCodes: expired });
  assert.equal(ranked.status, 'found');
  assert.equal(ranked.candidate.code, '483921');
  assert.equal(ranked.candidate.used, false);
});

test('background: Fill marks the code used in session storage and a resend wins the next search', async () => {
  const prior = { chrome: globalThis.chrome, fetch: globalThis.fetch, setInterval: globalThis.setInterval };
  const base = Date.now();
  let listener;
  const stored = { senders: {}, learnedSenders: {}, learnedAccounts: {}, primaryEmail: 'primary@example.com', accountSelections: {} };
  const sessionStore = {};
  let available = ['mail-1', 'mail-2'];
  const details = {
    'mail-1': { id: 'mail-1', internalDate: String(base - 60_000), payload: { headers: [{ name: 'From', value: 'Binance <codes@binance.com>' }, { name: 'Subject', value: 'Binance verification code' }], mimeType: 'text/plain', body: { data: Buffer.from('Your verification code is 483921').toString('base64url') } } },
    'mail-2': { id: 'mail-2', internalDate: String(base - 10_000), payload: { headers: [{ name: 'From', value: 'codes@mailer.test' }, { name: 'Subject', value: 'Login' }], mimeType: 'text/plain', body: { data: Buffer.from('Binance: Your email verification code is 847291').toString('base64url') } } }
  };
  globalThis.setInterval = () => 1;
  globalThis.chrome = {
    storage: {
      local: {
        get: async keys => {
          if (!keys) return { ...stored };
          const list = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(list.filter(key => key in stored).map(key => [key, stored[key]]));
        },
        set: async value => Object.assign(stored, value)
      },
      session: {
        get: async key => (key === 'usedCodes' ? { usedCodes: sessionStore.usedCodes } : { extraAccounts: [] }),
        set: async value => Object.assign(sessionStore, value)
      }
    },
    identity: { getAuthToken: async () => ({ token: 'token' }), removeCachedAuthToken: async () => {} },
    tabs: {
      get: async () => ({ url: 'https://www.binance.com/login' }),
      sendMessage: async (_id, message) => message.type === 'FIELD_STATUS'
        ? { origin: 'https://www.binance.com', fieldId: 'field-1' }
        : { status: 'inserted' },
      onRemoved: { addListener() {} }, onUpdated: { addListener() {} }
    },
    runtime: { onMessage: { addListener(fn) { listener = fn; } } }
  };
  globalThis.fetch = async url => {
    const path = new URL(url).pathname;
    if (path.endsWith('/messages')) {
      return { ok: true, status: 200, json: async () => ({ messages: available.map(id => ({ id })) }) };
    }
    return { ok: true, status: 200, json: async () => details[path.split('/').at(-1)] };
  };
  try {
    await importBackground(`../src/background.js?usedcodes=${Math.random()}`);
    const send = request => new Promise(resolve => listener(request, {}, resolve));
    const search = detectedAt => send({
      type: 'SEARCH_POPUP', tabId: 1, origin: 'https://www.binance.com', siteId: 'binance',
      fieldId: 'field-1', detectedAt, siteContext: { title: 'Binance' }
    });

    // Baseline: with both mails present the older high-scored code wins.
    const first = await search(base - 120_000);
    assert.equal(first.code, '483921');
    assert.equal(first.used, false);

    // Fill marks (messageId, code) as used in session storage.
    const inserted = await send({ type: 'INSERT_POPUP', tabId: 1, origin: 'https://www.binance.com', sessionId: first.sessionId });
    assert.equal(inserted.status, 'inserted');
    assert.equal(typeof sessionStore.usedCodes?.['mail-1:483921'], 'number');
    assert.ok(sessionStore.usedCodes['mail-1:483921'] > base - 60_000);
    assert.ok(sessionStore.usedCodes['mail-1:483921'] <= base + 180_000);

    // The next search surfaces the resent, still-unused code instead.
    const second = await search(base);
    assert.equal(second.code, '847291');
    assert.equal(second.used, false);

    // With only the used mail left it is still offered, flagged as used.
    available = ['mail-1'];
    const third = await search(base);
    assert.equal(third.code, '483921');
    assert.equal(third.used, true);
  } finally {
    globalThis.chrome = prior.chrome;
    globalThis.fetch = prior.fetch;
    globalThis.setInterval = prior.setInterval;
  }
});
