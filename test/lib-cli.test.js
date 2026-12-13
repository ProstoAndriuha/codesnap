import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  extractVerification,
  extractCodes,
  checkPhishingRisk,
  parseTotpInput,
  generateTotpCode,
  unwrapLink
} from '../lib/index.js';

const cliPath = fileURLToPath(new URL('../bin/codesnap-otp.js', import.meta.url));

test('lib/index.js extractVerification extracts OTP codes and activation links in pure Node.js', async () => {
  const now = Date.now();
  const res = extractVerification(
    {
      from: 'GitHub <noreply@github.com>',
      subject: 'Your GitHub verification code',
      body: 'Enter this verification code to sign in: 482913. Order #998877.',
      timestamp: now - 1000
    },
    { origin: 'https://github.com', now }
  );
  assert.equal(res.code, '482913');
  assert.deepEqual(extractCodes('Your code is 739104'), ['739104']);
  assert.equal(res.ranked?.status, 'found');

  const linkRes = extractVerification(
    {
      from: 'Linear <notifications@mail.linear.app>',
      subject: 'Confirm your email',
      html: '<a href="https://linear.app/auth/confirm?token=abc123def456">Confirm email</a>',
      timestamp: now - 1000
    },
    { origin: 'https://linear.app', now }
  );
  assert.equal(linkRes.link?.url, 'https://linear.app/auth/confirm?token=abc123def456');

  const entry = parseTotpInput('otpauth://totp/GitHub:dev@example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub');
  const totp = await generateTotpCode(entry, 1_700_000_000_000);
  assert.equal(totp.code, '324550');
  assert.equal(checkPhishingRisk('https://github.com').suspicious, false);
});

test('extractVerification returns ranked codes[] sorted by score, deduplicated, alongside the top code', () => {
  const now = Date.now();
  const res = extractVerification(
    {
      from: 'GitHub <noreply@github.com>',
      subject: 'Your GitHub verification code',
      body: 'Your code is 482913 and your backup code is 482913 and another code 739104',
      timestamp: now - 1000
    },
    { now }
  );
  // Backwards-compatible top pick stays a plain string.
  assert.equal(res.code, '739104');
  assert.equal(typeof res.code, 'string');
  // Full ranked candidate array: CodeCandidate objects, descending by score.
  assert.deepEqual(res.codes.map(item => item.code), ['739104', '482913']);
  assert.ok(res.codes[0].score > res.codes[1].score);
  for (const item of res.codes) {
    assert.equal(typeof item.code, 'string');
    assert.equal(typeof item.score, 'number');
  }
  // Deduplication: the repeated 482913 appears exactly once.
  assert.equal(new Set(res.codes.map(item => item.code)).size, res.codes.length);
  // `candidates` keeps mirroring the same ranked array.
  assert.deepEqual(res.candidates, res.codes);
  assert.equal(res.codes[0].code, res.code);
});

test('extractVerification returns ranked links[] sorted by score, unwrapped and deduplicated', () => {
  const now = Date.now();
  const wrapped = 'https://www.google.com/url?q=' + encodeURIComponent('https://github.com/verify?token=abc123def456789');
  const html = [
    `<a href="${wrapped}">Confirm email</a>`,
    '<a href="https://github.com/verify?token=abc123def456789">Verify your account</a>',
    '<a href="https://linear.app/auth/confirm?token=xyz987654321">Confirm email</a>'
  ].join(' ');
  const res = extractVerification(
    {
      from: 'GitHub <noreply@github.com>',
      subject: 'Confirm your email',
      html,
      timestamp: now - 1000
    },
    { origin: 'https://github.com', now }
  );
  // The Google-wrapped copy unwraps to the direct GitHub URL and deduplicates
  // into it, keeping the highest score; ordering stays descending by score.
  assert.deepEqual(res.links.map(item => item.url), [
    'https://github.com/verify?token=abc123def456789',
    'https://linear.app/auth/confirm?token=xyz987654321'
  ]);
  assert.ok(res.links[0].score > res.links[1].score);
  assert.equal(new Set(res.links.map(item => item.url)).size, res.links.length);
  assert.ok(res.links.every(item => !item.url.includes('google.com/url')));
  // Backwards-compatible top pick: unwrapped and matching links[0].
  assert.equal(res.link?.url, 'https://github.com/verify?token=abc123def456789');
  assert.equal(res.link?.url, res.links[0].url);

  // A wrapped-only link is returned unwrapped in both `link` and `links[]`.
  const wrappedOnly = extractVerification(
    {
      from: 'GitHub <noreply@github.com>',
      subject: 'Confirm your email',
      html: `<a href="${wrapped}">Confirm email</a>`,
      timestamp: now - 1000
    },
    { origin: 'https://github.com', now }
  );
  assert.equal(wrappedOnly.links.length, 1);
  assert.equal(wrappedOnly.links[0].url, 'https://github.com/verify?token=abc123def456789');
  assert.equal(wrappedOnly.link?.url, 'https://github.com/verify?token=abc123def456789');

  // Redirectors to unsafe (non-https) destinations are dropped entirely.
  const unsafe = 'https://www.google.com/url?q=' + encodeURIComponent('http://insecure.example.com/verify?token=abc123456789');
  const unsafeRes = extractVerification(
    {
      subject: 'Confirm your email',
      html: `<a href="${unsafe}">Confirm email</a>`,
      timestamp: now - 1000
    },
    { now }
  );
  assert.deepEqual(unsafeRes.links, []);
  assert.equal(unsafeRes.link, null);
});

test('extractVerification returns empty codes[] and links[] when nothing matches', () => {
  const now = Date.now();
  for (const input of ['Hello, there is nothing to verify here.', '']) {
    const res = extractVerification(input, { now });
    assert.equal(res.code, null);
    assert.deepEqual(res.codes, []);
    assert.deepEqual(res.candidates, []);
    assert.equal(res.link, null);
    assert.deepEqual(res.links, []);
  }

  const res = extractVerification(
    { from: 'someone@example.com', subject: 'Lunch tomorrow?', body: 'See you at noon.', timestamp: now - 1000 },
    { now }
  );
  assert.equal(res.code, null);
  assert.deepEqual(res.codes, []);
  assert.equal(res.link, null);
  assert.deepEqual(res.links, []);
});

test('codesnap-otp CLI extracts codes, generates TOTP, and checks phishing risk', () => {
  const extract = spawnSync(process.execPath, [cliPath, 'extract'], {
    input: 'Your verification code is 619204',
    encoding: 'utf8'
  });
  assert.equal(extract.status, 0, extract.stderr);
  assert.equal(extract.stdout.trim(), '619204');

  const extractJson = spawnSync(process.execPath, [cliPath, 'extract', '--origin', 'https://github.com', '--from', 'noreply@github.com', '--json'], {
    input: 'GitHub verification code: 554433',
    encoding: 'utf8'
  });
  assert.equal(extractJson.status, 0, extractJson.stderr);
  assert.equal(JSON.parse(extractJson.stdout).code, '554433');

  const totp = spawnSync(process.execPath, [cliPath, 'totp', 'JBSWY3DPEHPK3PXP', '--json'], {
    encoding: 'utf8'
  });
  assert.equal(totp.status, 0, totp.stderr);
  const parsedTotp = JSON.parse(totp.stdout);
  assert.match(parsedTotp.code, /^\d{6}$/);

  const safe = spawnSync(process.execPath, [cliPath, 'phishing', 'https://github.com', '--json'], {
    encoding: 'utf8'
  });
  assert.equal(safe.status, 0, safe.stderr);
  assert.equal(JSON.parse(safe.stdout).suspicious, false);
});

test('lib/index.js unwrapLink unwraps redirectors and rejects unsafe targets', () => {
  // Google /url
  assert.equal(
    unwrapLink('https://www.google.com/url?q=https://github.com/session'),
    'https://github.com/session'
  );
  // Microsoft SafeLinks
  assert.equal(
    unwrapLink('https://na01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexample.com%2Fverify&data=00'),
    'https://example.com/verify'
  );
  // Yahoo / GMX / Mail.com deref
  assert.equal(
    unwrapLink('https://deref-gmx.com/mail/client/redirect?redirectUrl=https%3A%2F%2Fnotion.so%2Fconfirm'),
    'https://notion.so/confirm'
  );
  // plain https URL passes through
  assert.equal(unwrapLink('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  // http target is rejected
  assert.equal(
    unwrapLink('https://www.google.com/url?q=http://insecure.example.com/'),
    null
  );
  // non-http(s) input is rejected
  assert.equal(unwrapLink('javascript:alert(1)'), null);
  assert.equal(unwrapLink('ftp://example.com/x'), null);
  // malformed input is rejected
  assert.equal(unwrapLink('not a url'), null);
  // redirector without a redirect param returns the wrapper itself (https, untouched)
  assert.equal(
    unwrapLink('https://na01.safelinks.protection.outlook.com/?data=00'),
    'https://na01.safelinks.protection.outlook.com/?data=00'
  );
  // Google wrapper without a destination is preserved safely.
  assert.equal(
    unwrapLink('https://www.google.com/url?sa=t'),
    'https://www.google.com/url?sa=t'
  );
  // Unsafe redirect schemes must never be returned.
  for (const scheme of ['javascript:alert(1)', 'data:text/html,unsafe', 'file:///etc/passwd']) {
    assert.equal(unwrapLink(`https://www.google.com/url?q=${encodeURIComponent(scheme)}`), null);
  }
  // Malformed redirect values are rejected.
  assert.equal(unwrapLink('https://www.google.com/url?q=%'), null);
  // Nested redirectors are followed until the HTTPS destination is reached.
  const nested = 'https://www.google.com/url?q=' + encodeURIComponent(
    'https://na01.safelinks.protection.outlook.com/?url=' + encodeURIComponent('https://example.com/verify')
  );
  assert.equal(unwrapLink(nested), 'https://example.com/verify');
  // An unsafe scheme in an inner redirector is also rejected.
  const nestedUnsafe = 'https://www.google.com/url?q=' + encodeURIComponent(
    'https://na01.safelinks.protection.outlook.com/?url=' + encodeURIComponent('file:///etc/passwd')
  );
  assert.equal(unwrapLink(nestedUnsafe), null);
});

test('codesnap-otp CLI unwrap prints the real destination, supports --json and stdin, and rejects unsafe URLs', () => {
  const wrapped = 'https://www.google.com/url?q=https://github.com/session';

  const plain = spawnSync(process.execPath, [cliPath, 'unwrap', wrapped], { encoding: 'utf8' });
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(plain.stdout.trim(), 'https://github.com/session');

  const json = spawnSync(process.execPath, [cliPath, 'unwrap', wrapped, '--json'], { encoding: 'utf8' });
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), { input: wrapped, url: 'https://github.com/session' });

  const stdin = spawnSync(process.execPath, [cliPath, 'unwrap'], { input: `${wrapped}
`, encoding: 'utf8' });
  assert.equal(stdin.status, 0, stdin.stderr);
  assert.equal(stdin.stdout.trim(), 'https://github.com/session');

  const unsafe = spawnSync(process.execPath, [cliPath, 'unwrap', 'javascript:alert(1)'], { encoding: 'utf8' });
  assert.equal(unsafe.status, 2);
  assert.equal(unsafe.stdout, '');
  assert.match(unsafe.stderr, /not a safe https/);

  const unsafeJson = spawnSync(process.execPath, [cliPath, 'unwrap', 'https://www.google.com/url?q=http://insecure.example.com/', '--json'], { encoding: 'utf8' });
  assert.equal(unsafeJson.status, 2);
  assert.equal(JSON.parse(unsafeJson.stdout).url, null);

  const missing = spawnSync(process.execPath, [cliPath, 'unwrap'], { input: '', encoding: 'utf8' });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /provide a URL/);
});
