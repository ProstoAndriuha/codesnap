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
