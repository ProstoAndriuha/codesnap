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
});

test('unwrapLink never unwraps to javascript:, data: or file: targets', () => {
  const unsafeTargets = [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(document.cookie)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'vbscript:msgbox(1)'
  ];
  for (const target of unsafeTargets) {
    const encoded = encodeURIComponent(target);
    for (const wrapped of [
      `https://www.google.com/url?q=${encoded}`,
      `https://google.com/url?url=${encoded}`,
      `https://na01.safelinks.protection.outlook.com/?url=${encoded}&data=00`,
      `https://mail.yahoo.com/d/folders/1?redirectUrl=${encoded}`,
      `https://deref-gmx.com/mail/client/redirect?redirectUrl=${encoded}`,
      `https://deref-mail.com/mail/client/redirect?u=${encoded}`
    ]) {
      assert.equal(unwrapLink(wrapped), null, wrapped);
    }
    assert.equal(unwrapLink(target), null, target);
  }
});

test('unwrapLink returns null for malformed and non-string input', () => {
  for (const input of ['', '   ', 'not a url', '//example.com/path', 'https://', 'https://exa mple.com/', null, undefined, 42, {}]) {
    assert.equal(unwrapLink(input), null, String(input));
  }
  // a redirect parameter that is not a URL is rejected, not passed through
  assert.equal(unwrapLink('https://www.google.com/url?q=not%20a%20url'), null);
  assert.equal(unwrapLink('https://na01.safelinks.protection.outlook.com/?url=%2Frelative%2Fpath'), null);
});

test('unwrapLink keeps the wrapper when the redirect parameter is missing or empty', () => {
  for (const wrapper of [
    'https://www.google.com/url',
    'https://www.google.com/url?q=',
    'https://www.google.com/url?sa=t&source=web',
    'https://deref-gmx.com/mail/client/redirect?other=1'
  ]) {
    assert.equal(unwrapLink(wrapper), wrapper);
  }
  // only Google's /url path is a redirector; a search URL is left alone
  assert.equal(
    unwrapLink('https://www.google.com/search?q=https://example.com'),
    'https://www.google.com/search?q=https://example.com'
  );
});

test('unwrapLink unwraps one redirector level at a time', () => {
  const inner = 'https://na01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexample.com%2Fverify';
  const nested = `https://www.google.com/url?q=${encodeURIComponent(inner)}`;
  assert.equal(unwrapLink(nested), inner);
  assert.equal(unwrapLink(unwrapLink(nested)), 'https://example.com/verify');
  // a nested unsafe target is still rejected on the second pass
  const nestedUnsafe = `https://www.google.com/url?q=${encodeURIComponent(
    'https://na01.safelinks.protection.outlook.com/?url=javascript%3Aalert(1)'
  )}`;
  assert.equal(unwrapLink(unwrapLink(nestedUnsafe)), null);
});

test('unwrapLink leaves safe https URLs untouched apart from URL normalisation', () => {
  for (const url of [
    'https://example.com/',
    'https://example.com/a?b=1#frag',
    'https://sub.example.co.uk:8443/path/to?x=%2F&y=2',
    'https://example.com/verify?token=abc%3D%3D'
  ]) {
    assert.equal(unwrapLink(url), url);
  }
  assert.equal(unwrapLink('HTTPS://EXAMPLE.com/Path'), 'https://example.com/Path');
  // an http redirector wrapping an https target still yields the https target
  assert.equal(unwrapLink('http://www.google.com/url?q=https://example.com/x'), 'https://example.com/x');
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
