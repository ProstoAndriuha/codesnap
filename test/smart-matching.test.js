import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCodeCandidates, extractCodes, rankCandidates, siteIdentity, matchesMaskedEmail, dkimDomains, checkPhishingRisk } from '../src/core.js';

test('extracts space-separated, hyphenated, emphasized HTML and subject-only OTP codes while ignoring URL numbers', () => {
  assert.deepEqual(extractCodes('Your login code is 483 921. Valid for 5 minutes.'), ['483921']);
  assert.deepEqual(extractCodes('Confirmation code: 48 39 21'), ['483921']);
  assert.deepEqual(extractCodes('Your code is AB3-9K2'), ['AB39K2']);
  assert.deepEqual(extractCodes('FB-847291 is your Facebook confirmation code'), ['847291']);
  assert.deepEqual(extractCodes('VK-192837 — ваш код подтверждения'), ['192837']);
  assert.deepEqual(extractCodes('Click https://example.com/verify?id=998877&ref=445566 or use code 310683'), ['310683']);

  const distantHtml = 'Please enter the following verification code on the login page where you started your session in another window right now to finish signing in: ' +
    '<table><tr><td><strong>749201</strong></td></tr></table>';
  assert.deepEqual(extractCodes(distantHtml, { html: distantHtml }), ['749201']);

  assert.deepEqual(extractCodes('Use this code to complete sign in.', { subject: '619482 is your login code' }), ['619482']);

  const preferred = extractCodeCandidates('PIN: 4411. Your verification code is 847291.', { expectedLength: 6 });
  assert.equal(preferred[0].code, '847291');
});

test('ecosystem and DKIM/Reply-To/body-domain attribution connect cross-domain mail safely without trusting phishing lookalikes', () => {
  const now = Date.now();

  const chatgptMail = {
    id: 'oai-1',
    from: 'OpenAI <noreply@tm.openai.com>',
    subject: 'Your ChatGPT code is 592814',
    body: 'Enter this verification code to sign in: 592814',
    timestamp: now - 2000
  };
  const chatgptResult = rankCandidates([chatgptMail], { siteId: 'generic', origin: 'https://chatgpt.com', now });
  assert.equal(chatgptResult.status, 'found');
  assert.equal(chatgptResult.candidate.code, '592814');
  assert.equal(chatgptResult.candidate.requiresReview, true);

  assert.equal(rankCandidates([chatgptMail], { siteId: 'generic', origin: 'https://chatgpt.com.evil.test', now }).status, 'none');

  const claudeMail = {
    id: 'cl-1',
    from: 'Anthropic <no-reply@mail.anthropic.com>',
    subject: 'Sign in to Claude',
    body: 'Your one-time code: 728194',
    timestamp: now - 2000
  };
  assert.equal(rankCandidates([claudeMail], { siteId: 'generic', origin: 'https://claude.ai', now }).candidate.code, '728194');

  const dkimMail = {
    id: 'dkim-1',
    from: 'mailer@sendgrid-relay.net',
    authResults: 'mx.google.com; dkim=pass header.d=mail.novaportal.co.uk; spf=pass',
    subject: 'Security code',
    body: 'Code: 492018',
    timestamp: now - 2000
  };
  const dkimResult = rankCandidates([dkimMail], { siteId: 'generic', origin: 'https://app.novaportal.co.uk', now });
  assert.equal(dkimResult.status, 'found');
  assert.equal(dkimResult.candidate.code, '492018');
  assert.equal(dkimResult.candidate.requiresReview, false);
  assert.deepEqual(dkimDomains(dkimMail.authResults), ['mail.novaportal.co.uk']);

  assert.equal(siteIdentity('https://app.example.com.ua').siteDomain, 'example.com.ua');
  assert.equal(siteIdentity('https://my-app.vercel.app').hostName, 'my-app');

  const maskedA = { id: 'm1', from: 'codes@example.com', subject: 'Verification code', body: 'Code: 111222', timestamp: now - 2000, accountEmail: 'alice.smith@gmail.com' };
  const maskedB = { id: 'm2', from: 'codes@example.com', subject: 'Verification code', body: 'Code: 333444', timestamp: now - 2000, accountEmail: 'bob.jones@gmail.com' };
  assert.equal(matchesMaskedEmail('alice.smith@gmail.com', 'al***th@gmail.com'), true);
  assert.equal(matchesMaskedEmail('bob.jones@gmail.com', 'al***th@gmail.com'), false);
  const maskedWinner = rankCandidates([maskedA, maskedB], {
    siteId: 'generic',
    origin: 'https://example.com',
    siteContext: { maskedEmail: 'al***th@gmail.com' },
    now
  });
  assert.equal(maskedWinner.status, 'found');
  assert.equal(maskedWinner.candidate.code, '111222');

  const subjectBrandOnly = {
    id: 'subj-1',
    from: 'noreply@mailer-relay.net',
    subject: 'Your AcmePortal login code',
    body: 'Verification code: 839201',
    timestamp: now - 2000
  };
  const subjMatch = rankCandidates([subjectBrandOnly], { siteId: 'generic', origin: 'https://app.acmeportal.com', now });
  assert.equal(subjMatch.status, 'found');
  assert.equal(subjMatch.candidate.code, '839201');
  assert.equal(subjMatch.candidate.requiresReview, true);
  assert.equal(rankCandidates([subjectBrandOnly], { siteId: 'generic', origin: 'https://acmeportal.com.evil.test', now }).status, 'none');
});

test('Linear ecosystem preset matches verification mail from mail.linear.app and rejects lookalike origins', () => {
  const now = Date.now();

  const linearMail = {
    id: 'lin-1',
    from: 'Linear <no-reply@mail.linear.app>',
    subject: 'Your Linear verification code',
    body: 'Verification code: 129483',
    timestamp: now - 2000
  };
  const linearResult = rankCandidates([linearMail], { siteId: 'generic', origin: 'https://linear.app', now });
  assert.equal(linearResult.status, 'found');
  assert.equal(linearResult.candidate.code, '129483');

  assert.equal(rankCandidates([linearMail], { siteId: 'generic', origin: 'https://linear.app.evil.test', now }).status, 'none');
});

test('Atlassian preset links Jira / Confluence / Bitbucket sign-in pages with Atlassian mail but not lookalikes', () => {
  const now = Date.now();
  const atlassianMail = {
    id: 'atl-1',
    from: 'Atlassian <noreply@am.atlassian.com>',
    subject: 'Your Atlassian verification code',
    body: 'Use this code to verify your email address: 418273',
    timestamp: now - 2000
  };
  for (const origin of ['https://atlassian.com', 'https://id.atlassian.com', 'https://acme.atlassian.net', 'https://bitbucket.org']) {
    const result = rankCandidates([atlassianMail], { siteId: 'generic', origin, now });
    assert.equal(result.status, 'found', origin);
    assert.equal(result.candidate.code, '418273', origin);
  }

  const bitbucketMail = {
    id: 'bb-1',
    from: 'Bitbucket <noreply@bitbucket.org>',
    subject: 'Confirm your email',
    body: 'Your one-time code: 905162',
    timestamp: now - 2000
  };
  assert.equal(rankCandidates([bitbucketMail], { siteId: 'generic', origin: 'https://id.atlassian.com', now }).candidate.code, '905162');

  for (const origin of ['https://atlassian.com.evil.test', 'https://bitbucket.org.evil.test', 'https://atlassian-login.test']) {
    assert.equal(rankCandidates([atlassianMail], { siteId: 'generic', origin, now }).status, 'none', origin);
    assert.equal(rankCandidates([bitbucketMail], { siteId: 'generic', origin, now }).status, 'none', origin);
  }

  assert.ok(siteIdentity('https://acme.atlassian.net').names.includes('jira'));
});

test('Phishing Guard flags punycode and visual homographs without flagging trusted or unrelated domains', () => {
  // Exact trusted ecosystem domain is not suspicious.
  assert.deepEqual(checkPhishingRisk('https://www.okx.com'), { suspicious: false });
  assert.deepEqual(checkPhishingRisk('https://paypal.com'), { suspicious: false });

  // Punycode lookalike of paypal.com ('pаypal' with a Cyrillic а).
  const idn = checkPhishingRisk('https://xn--pypal-4ve.com');
  assert.equal(idn.suspicious, true);
  assert.equal(idn.reason, 'idn_homograph');
  assert.equal(idn.targetDomain, 'paypal.com');

  // Visual homographs: '1' vs 'l' and '00' vs 'oo'.
  const vis1 = checkPhishingRisk('https://paypa1.com');
  assert.equal(vis1.suspicious, true);
  assert.equal(vis1.reason, 'visual_homograph');
  assert.equal(vis1.targetDomain, 'paypal.com');

  const vis2 = checkPhishingRisk('https://g00gle.com', ['google.com']);
  assert.equal(vis2.suspicious, true);
  assert.equal(vis2.reason, 'visual_homograph');
  assert.equal(vis2.targetDomain, 'google.com');

  // Unrelated domains are not falsely flagged.
  assert.deepEqual(checkPhishingRisk('https://news.example.org'), { suspicious: false });
});

test('Sentry ecosystem preset matches verification mail from md.getsentry.com and rejects lookalike origins', () => {
  const now = Date.now();

  const sentryMail = {
    id: 'snt-1',
    from: 'Sentry <security@md.getsentry.com>',
    subject: 'Your Sentry verification code',
    body: 'Verification code: 483920',
    timestamp: now - 2000
  };
  const sentryResult = rankCandidates([sentryMail], { siteId: 'generic', origin: 'https://sentry.io', now });
  assert.equal(sentryResult.status, 'found');
  assert.equal(sentryResult.candidate.code, '483920');

  assert.equal(rankCandidates([sentryMail], { siteId: 'generic', origin: 'https://sentry.io.evil.test', now }).status, 'none');
});

test('Twilio / SendGrid ecosystem preset matches verification mail from sendgrid.com and rejects lookalike origins', () => {
  const now = Date.now();

  const sendgridMail = {
    id: 'sg-1',
    from: 'SendGrid <no-reply@sendgrid.com>',
    subject: 'Your SendGrid verification code',
    body: 'Verification code: 920483',
    timestamp: now - 2000
  };
  const sendgridResult = rankCandidates([sendgridMail], { siteId: 'generic', origin: 'https://app.sendgrid.com', now });
  assert.equal(sendgridResult.status, 'found');
  assert.equal(sendgridResult.candidate.code, '920483');

  assert.equal(rankCandidates([sendgridMail], { siteId: 'generic', origin: 'https://sendgrid.com.evil.test', now }).status, 'none');

  const twilioMail = {
    id: 'tw-1',
    from: 'Twilio <no-reply@twilio.com>',
    subject: 'Your Twilio verification code',
    body: 'Verification code: 571036',
    timestamp: now - 2000
  };
  const twilioResult = rankCandidates([twilioMail], { siteId: 'generic', origin: 'https://console.twilio.com', now });
  assert.equal(twilioResult.status, 'found');
  assert.equal(twilioResult.candidate.code, '571036');

  assert.equal(rankCandidates([twilioMail], { siteId: 'generic', origin: 'https://twilio.com.evil.test', now }).status, 'none');
});

test('Railway / Render ecosystem preset matches verification mail from railway.app and rejects lookalike origins', () => {
  const now = Date.now();

  const railwayMail = {
    id: 'rw-1',
    from: 'Railway <notifications@railway.app>',
    subject: 'Your Railway verification code',
    body: 'Verification code: 103649',
    timestamp: now - 2000
  };
  const railwayResult = rankCandidates([railwayMail], { siteId: 'generic', origin: 'https://railway.app', now });
  assert.equal(railwayResult.status, 'found');
  assert.equal(railwayResult.candidate.code, '103649');

  assert.equal(rankCandidates([railwayMail], { siteId: 'generic', origin: 'https://railway.app.evil.test', now }).status, 'none');

  const renderMail = {
    id: 'rn-1',
    from: 'Render <no-reply@render.com>',
    subject: 'Your Render verification code',
    body: 'Verification code: 775302',
    timestamp: now - 2000
  };
  const renderResult = rankCandidates([renderMail], { siteId: 'generic', origin: 'https://render.com', now });
  assert.equal(renderResult.status, 'found');
  assert.equal(renderResult.candidate.code, '775302');

  assert.equal(rankCandidates([renderMail], { siteId: 'generic', origin: 'https://render.com.evil.test', now }).status, 'none');
});

test('Shopify preset links Shopify sign-in pages with Shopify mail but not lookalikes', () => {
  const now = Date.now();
  const shopifyMail = {
    id: 'shop-1',
    from: 'Shopify <noreply@mailer.shopify.com>',
    subject: 'Your Shopify verification code',
    body: 'Use this code to verify your email address: 418273',
    timestamp: now - 2000
  };
  for (const origin of ['https://shopify.com', 'https://accounts.shopify.com', 'https://admin.shopify.com']) {
    const result = rankCandidates([shopifyMail], { siteId: 'generic', origin, now });
    assert.equal(result.status, 'found', origin);
    assert.equal(result.candidate.code, '418273', origin);
  }
  for (const origin of ['https://shopify.com.evil.test', 'https://shopify-login.test']) {
    assert.equal(rankCandidates([shopifyMail], { siteId: 'generic', origin, now }).status, 'none', origin);
  }
});

test('Netlify preset links Netlify sign-in pages with Netlify mail but not lookalikes', () => {
  const now = Date.now();
  const netlifyMail = {
    id: 'netl-1',
    from: 'Netlify <noreply@mail.netlify.com>',
    subject: 'Your Netlify verification code',
    body: 'Enter this code to sign in: 905162',
    timestamp: now - 2000
  };
  for (const origin of ['https://netlify.com', 'https://app.netlify.com']) {
    const result = rankCandidates([netlifyMail], { siteId: 'generic', origin, now });
    assert.equal(result.status, 'found', origin);
    assert.equal(result.candidate.code, '905162', origin);
  }
  for (const origin of ['https://netlify.com.evil.test', 'https://netlify-app.test']) {
    assert.equal(rankCandidates([netlifyMail], { siteId: 'generic', origin, now }).status, 'none', origin);
  }
});

test('DigitalOcean preset links DigitalOcean sign-in pages with DigitalOcean mail but not lookalikes', () => {
  const now = Date.now();
  const digitaloceanMail = {
    id: 'do-1',
    from: 'DigitalOcean <noreply@email.digitalocean.com>',
    subject: 'Your DigitalOcean verification code',
    body: 'Verification code: 839201',
    timestamp: now - 2000
  };
  for (const origin of ['https://digitalocean.com', 'https://cloud.digitalocean.com']) {
    const result = rankCandidates([digitaloceanMail], { siteId: 'generic', origin, now });
    assert.equal(result.status, 'found', origin);
    assert.equal(result.candidate.code, '839201', origin);
  }
  for (const origin of ['https://digitalocean.com.evil.test', 'https://digitalocean-cloud.test']) {
    assert.equal(rankCandidates([digitaloceanMail], { siteId: 'generic', origin, now }).status, 'none', origin);
  }
});

test('Cursor preset links Cursor sign-in pages with Cursor mail but not lookalikes', () => {
const now = Date.now();
const cursorMail = {
id: 'cursor-1',
from: 'Cursor <noreply@mail.cursor.com>',
subject: 'Your Cursor verification code',
body: 'Use this code to sign in to Cursor: 614829',
timestamp: now - 2000
};
for (const origin of ['https://cursor.com', 'https://cursor.sh']) {
const result = rankCandidates([cursorMail], { siteId: 'generic', origin, now });
assert.equal(result.status, 'found', origin);
assert.equal(result.candidate.code, '614829', origin);
}
for (const origin of ['https://cursor.com.evil.test', 'https://cursor-login.test']) {
assert.equal(rankCandidates([cursorMail], { siteId: 'generic', origin, now }).status, 'none', origin);
}
});

test('Auth0/Okta preset links Auth0 and Okta sign-in pages with Auth0/Okta mail but not lookalikes', () => {
const now = Date.now();
const auth0Mail = {
id: 'auth0-1',
from: 'Auth0 <noreply@auth0.com>',
subject: 'Your Auth0 verification code',
body: 'Verification code: 729154',
timestamp: now - 2000
};
const oktaMail = {
id: 'okta-1',
from: 'Okta <noreply@okta.com>',
subject: 'Your Okta verification code',
body: 'Verification code: 583910',
timestamp: now - 2000
};
const auth0Result = rankCandidates([auth0Mail], { siteId: 'generic', origin: 'https://auth0.com', now });
assert.equal(auth0Result.status, 'found', 'https://auth0.com');
assert.equal(auth0Result.candidate.code, '729154', 'https://auth0.com');
const oktaResult = rankCandidates([oktaMail], { siteId: 'generic', origin: 'https://okta.com', now });
assert.equal(oktaResult.status, 'found', 'https://okta.com');
assert.equal(oktaResult.candidate.code, '583910', 'https://okta.com');
assert.equal(rankCandidates([auth0Mail], { siteId: 'generic', origin: 'https://auth0.com.evil.test', now }).status, 'none', 'https://auth0.com.evil.test');
assert.equal(rankCandidates([oktaMail], { siteId: 'generic', origin: 'https://okta-login.test', now }).status, 'none', 'https://okta-login.test');
});
