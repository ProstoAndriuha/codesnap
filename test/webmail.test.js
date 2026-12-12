import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const webmailSource = readFileSync(new URL('../src/webmail.js', import.meta.url), 'utf8');

function loadWebmail(html, url) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only' });
  dom.window.eval(webmailSource);
  return { dom, api: dom.window.CodeSnapWebmail };
}

test('CodeSnapWebmail reads Yandex, Outlook, Yahoo, Mail.ru and Proton messages locally and unwraps SafeLinks', () => {
  const now = Date.now();

  const yandex = loadWebmail(`
    <div class="mail-User-Name">user@yandex.ru</div>
    <h1 class="mail-Message-Toolbar-Subject">Код подтверждения Notion</h1>
    <span class="mail-Message-Sender-Email">noreply@notion.so</span>
    <span class="mail-Message-Head-RecievedDate">только что</span>
    <div class="mail-Message-Body-Content">Ваш код: 492018. <a href="https://www.notion.so/verify?token=abc123456789">Подтвердить</a></div>
  `, 'https://mail.yandex.ru/?uid=1#inbox');
  const yScan = yandex.api.scanDocument(yandex.dom.window.document, 'mail.yandex.ru', now);
  assert.equal(yScan.provider, 'yandex');
  assert.equal(yScan.accountEmail, 'user@yandex.ru');
  assert.equal(yScan.messages.length, 1);
  assert.match(yScan.messages[0].body, /492018/);
  assert.equal(yScan.messages[0].links[0].url, 'https://www.notion.so/verify?token=abc123456789');
  yandex.dom.window.close();

  const outlook = loadWebmail(`
    <div id="mectrl_currentAccount_secondary">user@outlook.com</div>
    <div role="heading" aria-level="2">Confirm email</div>
    <div data-testid="SenderPersona">security@linear.app</div>
    <time datetime="${new Date(now - 20_000).toISOString()}">1m</time>
    <div aria-label="Message body">
      <a href="https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Flinear.app%2Fverify%3Ftoken%3Dxyz987654321&amp;data=05">Verify email</a>
    </div>
  `, 'https://outlook.live.com/mail/0/inbox');
  const oScan = outlook.api.scanDocument(outlook.dom.window.document, 'outlook.live.com', now);
  assert.equal(oScan.provider, 'outlook');
  assert.equal(oScan.accountEmail, 'user@outlook.com');
  assert.equal(oScan.messages[0].links[0].url, 'https://linear.app/verify?token=xyz987654321');
  outlook.dom.window.close();

  const yahoo = loadWebmail(`
    <h1 data-test-id="message-group-subject">Bybit Verification</h1>
    <span data-test-id="message-from">noreply@bybit.com</span>
    <span data-test-id="message-date">2 мин назад</span>
    <div data-test-id="message-view-body-content">Your verification code is 718293</div>
  `, 'https://mail.yahoo.com/d/folders/1');
  const yaScan = yahoo.api.scanDocument(yahoo.dom.window.document, 'mail.yahoo.com', now);
  assert.equal(yaScan.provider, 'yahoo');
  assert.match(yaScan.messages[0].body, /718293/);
  yahoo.dom.window.close();

  const mailru = loadWebmail(`
    <span class="ph-project__user-name">user@mail.ru</span>
    <h2 class="thread-subject">Код входа</h2>
    <span class="letter-contact" title="noreply@okx.com">OKX</span>
    <span class="letter__date">just now</span>
    <div class="letter-body">Ваш код подтверждения: 384729</div>
  `, 'https://e.mail.ru/inbox/');
  const mrScan = mailru.api.scanDocument(mailru.dom.window.document, 'e.mail.ru', now);
  assert.equal(mrScan.provider, 'mailru');
  assert.equal(mrScan.accountEmail, 'user@mail.ru');
  assert.match(mrScan.messages[0].body, /384729/);
  mailru.dom.window.close();

  const proton = loadWebmail(`
    <h1 data-testid="conversation-header:subject">Discord Login</h1>
    <span data-testid="message-header:from">noreply@discord.com</span>
    <time data-testid="item-date">1 min ago</time>
    <div data-testid="message-content:body">Verification code: 649201</div>
  `, 'https://mail.proton.me/u/0/inbox');
  const pScan = proton.api.scanDocument(proton.dom.window.document, 'mail.proton.me', now);
  assert.equal(pScan.provider, 'proton');
  assert.match(pScan.messages[0].body, /649201/);
  proton.dom.window.close();
});

test('Outlook rowSubject prefers its explicit subject selector over the sender span', () => {
  const now = Date.now();
  const { dom, api } = loadWebmail(`
    <div role="option" aria-label="Demo verification message">
      <span title="sender@example.test">sender@example.test</span>
      <span data-testid="subject">Verification subject</span>
      <time datetime="${new Date(now - 20_000).toISOString()}">1m ago</time>
    </div>
  `, 'https://outlook.live.com/mail/0/inbox');
  try {
    const scan = api.scanDocument(dom.window.document, 'outlook.live.com', now);
    assert.equal(scan.messages.length, 1);
    assert.equal(scan.messages[0].from, 'sender@example.test');
    assert.equal(scan.messages[0].subject, 'Verification subject');
  } finally {
    dom.window.close();
  }
});

test('Outlook row sender prefers the email in title and falls back to visible name', () => {
  const now = new Date(2026, 11, 6, 8, 20).getTime();
  const { dom, api } = loadWebmail(`
    <div role="option" aria-label="Demo row one">
      <span title="sender@example.test">Demo Sender</span>
      <span data-testid="subject">First subject</span>
      <time datetime="${new Date(now - 60_000).toISOString()}"></time>
    </div>
    <div role="option" aria-label="Demo row two">
      <span title="not-an-email@">Visible Name Fallback</span>
      <span data-testid="subject">Second subject</span>
      <time datetime="${new Date(now - 120_000).toISOString()}"></time>
    </div>
  `, 'https://outlook.live.com/mail/0/inbox');
  try {
    const scan = api.scanDocument(dom.window.document, 'outlook.live.com', now);
    assert.equal(scan.messages.length, 2);
    assert.equal(scan.messages[0].from, 'sender@example.test');
    assert.equal(scan.messages[1].from, 'Visible Name Fallback');
  } finally {
    dom.window.close();
  }
});

test('Outlook parses the observed English row label when child subject and preview fields are unavailable', () => {
  const now = new Date(2026, 11, 6, 8, 20).getTime();
  const { dom, api } = loadWebmail(`
    <div role="option"
      aria-label="Unread Demo Sender Verification Code 8:17 AM Hello, Your verification message is ready."
      data-unread="true">
      <span title="sender@example.test">Demo Sender</span>
      <span>Verification Code</span>
      <time title="Sun 12/6/2026 8:17 AM"></time>
      <span>Hello, Your verification message is ready.</span>
    </div>
    <div role="option"
      aria-label="Demo Sender Verification Code 8:18 AM Hello, A second demo message is ready.">
      <span title="sender@example.test">Demo Sender</span>
      <span>Verification Code</span>
      <time title="Sun 12/6/2026 8:18 AM"></time>
      <span>Hello, A second demo message is ready.</span>
    </div>
  `, 'https://outlook.live.com/mail/0/inbox');
  try {
    const scan = api.scanDocument(dom.window.document, 'outlook.live.com', now);
    assert.equal(scan.messages.length, 2);
    assert.equal(scan.messages[0].from, 'sender@example.test');
    assert.equal(scan.messages[0].subject, 'Verification Code');
    assert.equal(scan.messages[0].timestamp, now - 3 * 60_000);
    assert.match(scan.messages[0].body, /Hello, Your verification message is ready\./);
    assert.equal(scan.messages[1].subject, 'Verification Code');
    assert.match(scan.messages[1].body, /Hello, A second demo message is ready\./);
    assert.notEqual(scan.messages[0].snapshotKey, scan.messages[1].snapshotKey);
    assert.equal(scan.unreadHints.length, 1);
    assert.equal(scan.unreadHints[0].subject, 'Verification Code');
  } finally {
    dom.window.close();
  }
});

test('Outlook parses row label when the timestamp has both datetime and display title', () => {
  const now = new Date(2026, 11, 6, 9, 51).getTime();
  const receivedAt = now - 2 * 60_000;
  const displayDate = new Date(receivedAt).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'numeric',
    day: 'numeric',
    year: 'numeric'
  });
  const displayTime = new Date(receivedAt).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit'
  });
  const clock = displayTime;
  const { dom, api } = loadWebmail(`
    <div role="option"
      aria-label="Unread Demo Sender Verification Code Test ${clock} Your verification code is 482917."
      data-unread="true">
      <span title="sender@example.test">Demo Sender</span>
      <span>Verification Code Test</span>
      <time datetime="${new Date(receivedAt).toISOString()}" title="${displayDate} ${displayTime}"></time>
      <span>Your verification code is 482917.</span>
    </div>
  `, 'https://outlook.live.com/mail/0/inbox');
  try {
    const scan = api.scanDocument(dom.window.document, 'outlook.live.com', now);
    assert.equal(scan.provider, 'outlook');
    assert.equal(scan.messages.length, 1);
    assert.equal(scan.messages[0].from, 'sender@example.test');
    assert.equal(scan.messages[0].subject, 'Verification Code Test');
    assert.equal(scan.messages[0].timestamp, receivedAt);
    assert.match(scan.messages[0].body, /Your verification code is 482917\./);
    assert.equal(scan.unreadHints.length, 1);
  } finally {
    dom.window.close();
  }
});

test('Outlook child subject selector takes precedence over the row-label subject', () => {
  const now = new Date(2026, 11, 6, 8, 20).getTime();
  const { dom, api } = loadWebmail(`
    <div role="option"
      aria-label="Unread Demo Sender Label Subject 8:17 AM Label preview text">
      <span title="sender@example.test">Demo Sender</span>
      <span data-testid="subject">Child subject</span>
      <time title="Sun 12/6/2026 8:17 AM"></time>
    </div>
  `, 'https://outlook.live.com/mail/0/inbox');
  try {
    const scan = api.scanDocument(dom.window.document, 'outlook.live.com', now);
    assert.equal(scan.messages.length, 1);
    assert.equal(scan.messages[0].subject, 'Child subject');
    assert.match(scan.messages[0].body, /Label preview text/);
  } finally {
    dom.window.close();
  }
});

test('Outlook leaves label fields unresolved when sender or label boundaries are malformed', () => {
  const now = new Date(2026, 11, 6, 8, 20).getTime();
  const { dom, api } = loadWebmail(`
    <div role="option" aria-label="Unread Another Sender Misleading Subject 8:17 AM Misleading preview">
      <span title="sender@example.test">Demo Sender</span>
      <time title="Sun 12/6/2026 8:17 AM"></time>
    </div>
    <div role="option" aria-label="Unread Demo Sender Missing Sender Name 8:17 AM Preview text">
      <span>Visible row content without sender</span>
      <time title="Sun 12/6/2026 8:17 AM"></time>
    </div>
  `, 'https://outlook.live.com/mail/0/inbox');
  try {
    const scan = api.scanDocument(dom.window.document, 'outlook.live.com', now);
    assert.equal(scan.messages.length, 2);
    assert.equal(scan.messages[0].from, 'sender@example.test');
    assert.equal(scan.messages[0].subject, '');
    assert.equal(scan.messages[1].from, '');
    assert.equal(scan.messages[1].subject, '');
  } finally {
    dom.window.close();
  }
});

test('Outlook still rejects row timestamps older than the existing freshness window', () => {
  const now = new Date(2026, 11, 6, 8, 20).getTime();
  const { dom, api } = loadWebmail(`
    <div role="option"
      aria-label="Unread Demo Sender Verification Code 7:50 AM Preview text"
      data-unread="true">
      <span title="sender@example.test">Demo Sender</span>
      <time title="Sun 12/6/2026 7:50 AM"></time>
    </div>
  `, 'https://outlook.live.com/mail/0/inbox');
  try {
    const scan = api.scanDocument(dom.window.document, 'outlook.live.com', now);
    assert.equal(scan.messages.length, 0);
    assert.equal(scan.unreadHints.length, 0);
  } finally {
    dom.window.close();
  }
});

test('Outlook reads expanded messages from semantic and machine-readable attributes', () => {
  const now = Date.now();
  const { dom, api } = loadWebmail(`
    <html lang="de">
      <div role="heading" aria-level="2">Demo Anmeldung</div>
      <div data-testid="SenderPersona">sender@example.test</div>
      <div aria-label="Nov 23, 2026 at 10:44 AM"></div>
      <time datetime="${new Date(now - 20_000).toISOString()}">13:45</time>
      <div data-test-id="mail-message-body">Ihre Anmeldung wurde bestätigt.</div>
    </html>
  `, 'https://outlook.live.com/mail/0/inbox');
  try {
    const scan = api.scanDocument(dom.window.document, 'outlook.live.com', now);
    assert.equal(scan.messages.length, 1);
    assert.equal(scan.messages[0].from, 'sender@example.test');
    assert.equal(scan.messages[0].timestamp, now - 20_000);
    assert.match(scan.messages[0].body, /Ihre Anmeldung wurde bestätigt/);
  } finally {
    dom.window.close();
  }
});

test('Outlook leaves the row subject empty when no specific subject selector matches', () => {
  const now = Date.now();
  const { dom, api } = loadWebmail(`
    <div role="option" aria-label="Demo message" data-unread="true">
      <span title="sender@example.test">sender@example.test</span>
      <a>Open message</a>
      <a>Archive</a>
      <span role="link">Other action</span>
      <time datetime="${new Date(now - 20_000).toISOString()}"></time>
    </div>
  `, 'https://outlook.live.com/mail/0/inbox');
  try {
    const scan = api.scanDocument(dom.window.document, 'outlook.live.com', now);
    assert.equal(scan.messages.length, 1);
    assert.equal(scan.messages[0].from, 'sender@example.test');
    assert.equal(scan.messages[0].subject, '');
    assert.match(scan.messages[0].body, /Open message.*Archive.*Other action/);
    assert.equal(scan.unreadHints.length, 1);
    assert.equal(scan.unreadHints[0].subject, '');
  } finally {
    dom.window.close();
  }
});

test('Non-Outlook row subject text fallback remains unchanged', () => {
  const now = Date.now();
  const rowText = 'codes@example.test Preview text just now';
  const { dom, api } = loadWebmail(`
    <div class="mail-MessageSnippet is-unread">
      <span class="mail-MessageSnippet-FromText">codes@example.test</span>
      <span>Preview text</span>
      <span class="mail-MessageSnippet-Item_date">just now</span>
    </div>
  `, 'https://mail.yandex.ru/');
  try {
    const scan = api.scanDocument(dom.window.document, 'mail.yandex.ru', now);
    assert.equal(scan.messages.length, 1);
    assert.equal(scan.messages[0].subject, rowText);
    assert.equal(scan.unreadHints[0].subject, rowText);
  } finally {
    dom.window.close();
  }
});

test('Outlook row text distinguishes duplicate sender and subject rows without timestamps', () => {
  const now = new Date(2026, 10, 23, 10, 45).getTime();
  const rows = includeTimes => `
    <div data-convid="demo-one">
      <span title="sender@example.test">sender@example.test</span>
      <span data-testid="subject">Shared subject</span>
      <span>Preview: first request</span>
      ${includeTimes ? `<time datetime="${new Date(now - 60_000).toISOString()}"></time>` : ''}
    </div>
    <div data-convid="demo-two">
      <span title="sender@example.test">sender@example.test</span>
      <span data-testid="subject">Shared subject</span>
      <span>Preview: second request</span>
      ${includeTimes ? `<time datetime="${new Date(now - 120_000).toISOString()}"></time>` : ''}
    </div>
  `;
  const initial = loadWebmail(rows(true), 'https://outlook.live.com/mail/0/inbox');
  try {
    const firstScan = initial.api.scanDocument(initial.dom.window.document, 'outlook.live.com', now);
    assert.equal(firstScan.messages.length, 2);
    assert.notEqual(firstScan.messages[0].snapshotKey, firstScan.messages[1].snapshotKey);

    const seenTimestamps = new Map(firstScan.messages.map(message => [message.snapshotKey, message.timestamp]));
    const missingTimes = loadWebmail(rows(false), 'https://outlook.live.com/mail/0/inbox');
    try {
      const noHistory = missingTimes.api.scanDocument(missingTimes.dom.window.document, 'outlook.live.com', now);
      assert.equal(noHistory.messages.length, 0);

      const recovered = missingTimes.api.scanDocument(missingTimes.dom.window.document, 'outlook.live.com', now, seenTimestamps);
      assert.equal(recovered.messages.length, 2);
      assert.equal(recovered.messages[0].timestamp, now - 60_000);
      assert.equal(recovered.messages[1].timestamp, now - 120_000);
      assert.match(recovered.messages[0].body, /Preview: first request/);
      assert.match(recovered.messages[1].body, /Preview: second request/);
    } finally {
      missingTimes.dom.window.close();
    }
  } finally {
    initial.dom.window.close();
  }
});

test('Outlook row signature retains preview text after long sender and subject values', () => {
  const now = new Date(2026, 10, 23, 10, 45).getTime();
  const sender = `Demo Sender ${'S'.repeat(90)}`;
  const subject = `Shared subject ${'Q'.repeat(90)}`;
  const rows = includeTimes => `
    <div data-convid="long-demo-one">
      <span title="sender@example.test">${sender}</span>
      <span data-testid="subject">${subject}</span>
      <span>Preview: first long-field request</span>
      ${includeTimes ? `<time datetime="${new Date(now - 60_000).toISOString()}"></time>` : ''}
    </div>
    <div data-convid="long-demo-two">
      <span title="sender@example.test">${sender}</span>
      <span data-testid="subject">${subject}</span>
      <span>Preview: second long-field request</span>
      ${includeTimes ? `<time datetime="${new Date(now - 120_000).toISOString()}"></time>` : ''}
    </div>
  `;
  const initial = loadWebmail(rows(true), 'https://outlook.live.com/mail/0/inbox');
  try {
    const firstScan = initial.api.scanDocument(initial.dom.window.document, 'outlook.live.com', now);
    assert.equal(firstScan.messages.length, 2);
    assert.notEqual(firstScan.messages[0].snapshotKey, firstScan.messages[1].snapshotKey);

    const seenTimestamps = new Map(firstScan.messages.map(message => [message.snapshotKey, message.timestamp]));
    const missingTimes = loadWebmail(rows(false), 'https://outlook.live.com/mail/0/inbox');
    try {
      const recovered = missingTimes.api.scanDocument(missingTimes.dom.window.document, 'outlook.live.com', now, seenTimestamps);
      assert.equal(recovered.messages.length, 2);
      assert.equal(recovered.messages[0].timestamp, now - 60_000);
      assert.equal(recovered.messages[1].timestamp, now - 120_000);
    } finally {
      missingTimes.dom.window.close();
    }
  } finally {
    initial.dom.window.close();
  }
});

test('Outlook keeps legacy AM/PM and title timestamp fallbacks after machine-readable checks', () => {
  const now = new Date(2026, 10, 23, 10, 45).getTime();
  const expanded = loadWebmail(`
    <div role="heading" aria-level="2">Demo verification</div>
    <div data-testid="SenderPersona">sender@example.test</div>
    <div aria-label="Nov 23, 2026 at 10:44 AM"></div>
    <div aria-label="Message body">A recent demo message body.</div>
  `, 'https://outlook.live.com/mail/0/inbox');
  try {
    const scan = expanded.api.scanDocument(expanded.dom.window.document, 'outlook.live.com', now);
    assert.equal(scan.messages.length, 1);
    assert.equal(scan.messages[0].timestamp, now - 60_000);
  } finally {
    expanded.dom.window.close();
  }

  const row = loadWebmail(`
    <div data-convid="demo-conversation">
      <span title="sender@example.test">sender@example.test</span>
      <span data-testid="subject">Demo subject</span>
      <span title="Nov 23, 2026 at 10:43 AM"></span>
    </div>
  `, 'https://outlook.live.com/mail/0/inbox');
  try {
    const scan = row.api.scanDocument(row.dom.window.document, 'outlook.live.com', now);
    assert.equal(scan.messages.length, 1);
    assert.equal(scan.messages[0].timestamp, now - 120_000);
  } finally {
    row.dom.window.close();
  }
});

test('CodeSnapWebmail rejects yesterday/old messages and surfaces unread row hints', () => {
  const now = Date.now();
  const yandexOld = loadWebmail(`
    <div class="mail-MessageSnippet is-unread">
      <span class="mail-MessageSnippet-FromText">codes@example.com</span>
      <span class="mail-MessageSnippet-Item_subject">Verification code</span>
      <span class="mail-MessageSnippet-Item_date">вчера</span>
    </div>
    <div class="mail-MessageSnippet is-unread">
      <span class="mail-MessageSnippet-FromText">codes@example.com</span>
      <span class="mail-MessageSnippet-Item_subject">Example verification code</span>
      <span class="mail-MessageSnippet-Item_date">только что</span>
    </div>
  `, 'https://mail.yandex.ru/');
  const scan = yandexOld.api.scanDocument(yandexOld.dom.window.document, 'mail.yandex.ru', now);
  assert.equal(scan.messages.length, 1);
  assert.equal(scan.unreadHints.length, 1);
  assert.equal(yandexOld.api.parseRelativeTimestamp('12 окт', now), null);
  assert.equal(yandexOld.api.parseRelativeTimestamp('2 hours ago', now), null);
  assert.equal(yandexOld.api.parseRelativeTimestamp('yesterday', now), null);
  assert.ok(yandexOld.api.parseRelativeTimestamp('3 мин назад', now) !== null);
  yandexOld.dom.window.close();
});

test('localized relative timestamps (DE/FR/ES/TR/UK/PL) parse just-now and recent minutes', () => {
  const now = Date.now();
  const { dom, api } = loadWebmail('<div></div>', 'https://mail.google.com/mail/u/0/');
  try {
    for (const text of ['gerade eben', "à l'instant", 'À l’instant', 'ahora mismo', 'hace un momento', 'şimdi', 'az önce', 'щойно', 'Щойно', 'przed chwilą', '< 1 хв', '<1 dk']) {
      assert.equal(api.parseRelativeTimestamp(text, now), now - 5_000, text);
    }
    const minutes = {
      'vor 2 Min.': 2,
      'vor 5 Minuten': 5,
      'vor 1 Minute': 1,
      'il y a 3 min': 3,
      'il y a 7 minutes': 7,
      'hace 2 min': 2,
      'hace 10 minutos': 10,
      '4 dk önce': 4,
      '15 dakika önce': 15,
      '3 хв тому': 3,
      '5 хвилин тому': 5,
      '2 хвилини тому': 2,
      '1 хвилину тому': 1,
      '3 min temu': 3,
      '5 minut temu': 5,
      '2 minuty temu': 2,
      '1 minutę temu': 1,
    };
    for (const [text, mins] of Object.entries(minutes)) {
      assert.equal(api.parseRelativeTimestamp(text, now), now - mins * 60_000, text);
    }
    const seconds = {
      'vor 30 Sek.': 30,
      'vor 45 Sekunden': 45,
      'il y a 20 secondes': 20,
      'hace 15 segundos': 15,
      '10 sn önce': 10,
      '40 saniye önce': 40,
      '25 секунд тому': 25,
      '12 sekund temu': 12,
      '3 sekundy temu': 3,
    };
    for (const [text, secs] of Object.entries(seconds)) {
      assert.equal(api.parseRelativeTimestamp(text, now), now - secs * 1000, text);
    }
    for (const text of [
      'vor 25 Minuten', 'il y a 45 minutes', 'hace 30 minutos', '50 dakika önce', '30 хвилин тому', '40 minut temu',
      'vor 2 Stunden', 'il y a 3 heures', 'hace 2 horas', '2 saat önce', '2 години тому', '2 godziny temu',
      'vor 3 Tagen', 'il y a 3 jours', 'hace 3 días', '3 gün önce', '3 дні тому', '3 dni temu',
      'gestern', 'hier', 'ayer', 'dün', 'вчора', 'wczoraj', '2 mies. temu', '2 mois',
    ]) {
      assert.equal(api.parseRelativeTimestamp(text, now), null, text);
    }
  } finally {
    dom.window.close();
  }
});

test('localized old units are rejected even when a recent clock follows them', () => {
  const now = Date.now();
  const { dom, api } = loadWebmail('<div></div>', 'https://mail.google.com/mail/u/0/');
  try {
    const recent = new Date(now - 10 * 60_000);
    const clock = `${String(recent.getHours()).padStart(2, '0')}:${String(recent.getMinutes()).padStart(2, '0')}`;
    for (const text of [
      `vor 2 Stunden, ${clock}`, `vor 3 Tagen, ${clock}`, `vor 2 Wochen, ${clock}`, `vor 3 Monaten, ${clock}`, `vor 2 Jahren, ${clock}`, `vor 2 Std., ${clock}`,
      `il y a 2 heures, ${clock}`, `il y a 3 jours, ${clock}`, `il y a 2 semaines, ${clock}`, `il y a 3 mois, ${clock}`, `il y a 2 ans, ${clock}`,
      `hace 2 horas, ${clock}`, `hace 3 días, ${clock}`, `hace 2 semanas, ${clock}`, `hace 3 meses, ${clock}`, `hace 2 años, ${clock}`,
      `2 saat önce, ${clock}`, `3 gün önce, ${clock}`, `2 hafta önce, ${clock}`, `3 ay önce, ${clock}`, `2 yıl önce, ${clock}`,
      `2 години тому, ${clock}`, `3 дні тому, ${clock}`, `2 тижні тому, ${clock}`, `3 місяці тому, ${clock}`, `2 роки тому, ${clock}`,
      `2 godziny temu, ${clock}`, `3 dni temu, ${clock}`, `2 tygodnie temu, ${clock}`, `3 miesiące temu, ${clock}`, `2 lata temu, ${clock}`,
    ]) {
      assert.equal(api.parseRelativeTimestamp(text, now), null, text);
    }
  } finally {
    dom.window.close();
  }
});

test('Gmail and Yandex accept current full timestamps and reject old or undated mail', () => {
  const now = new Date(2026, 10, 23, 10, 45).getTime();
  const { dom, api } = loadWebmail(`
    <a data-email="tester@example.test"></a>
    <div role="region"><h2 class="hP">Verification</h2><span class="g3" title="Nov 23, 2026 at 10:44 AM"></span><div class="a3s">Demo OTP 483921</div></div>
    <div role="region"><span class="g3" title="Nov 22, 2026 at 10:44 AM"></span><div class="a3s">Yesterday OTP 273018</div></div>
  `, 'https://mail.google.com/mail/u/0/');
  try {
    const scan = api.scanDocument(dom.window.document, 'mail.google.com', now);
    assert.equal(scan.accountEmail, 'tester@example.test');
    assert.equal(scan.messages.length, 1);
    assert.match(scan.messages[0].body, /483921/);
    assert.equal(api.parseRelativeTimestamp('23 ноября 2026 г., 10:44', now), now - 60_000);
    assert.equal(api.parseRelativeTimestamp('23.11.2026, 10:44', now), now - 60_000);
    assert.equal(api.parseRelativeTimestamp('22 ноября 2026 г., 10:44', now), null);
    assert.equal(api.parseRelativeTimestamp('', now), null);
  } finally {
    dom.window.close();
  }
});

test('localized absolute timestamps (DE/FR/ES/PL/UK/TR) stay fresh and old dates are rejected', () => {
  const now = new Date(2026, 11, 6, 8, 31).getTime();
  const { dom, api } = loadWebmail('<div></div>', 'https://mail.google.com/mail/u/0/');
  try {
    const fresh = [
      'Sa., 6. Dez. 2026, 08:30',
      'Sa., 6. Dezember 2026, 08:30',
      'sam. 6 déc. 2026, 08:30',
      'sáb., 6 dic. 2026, 8:30',
      'sob., 6 gru 2026, 08:30',
      'сб, 6 груд. 2026, 08:30',
      '6 Ara 2026 08:30',
    ];
    for (const text of fresh) {
      const ts = api.parseRelativeTimestamp(text, now);
      assert.ok(ts !== null, `expected a fresh timestamp for ${text}`);
      assert.ok(now - ts >= -60_000 && now - ts <= 20 * 60_000, `expected the 20-minute window for ${text}`);
    }
    assert.equal(api.parseRelativeTimestamp('Sa., 5. Dez. 2026, 08:30', now), null);
    assert.equal(api.parseRelativeTimestamp('sam. 6 déc. 2025, 08:30', now), null);
    assert.equal(api.parseRelativeTimestamp('сб, 6 груд. 2025, 08:30', now), null);
    assert.equal(api.parseRelativeTimestamp('6 Ara 2026 09:30', now), null);
  } finally {
    dom.window.close();
  }
});

test('Gmail finds the newest code after five expired expanded messages', () => {
  const now = Date.now();
  const { dom, api } = loadWebmail(`
    <h2 class="hP">Verification</h2>
    ${Array.from({ length: 5 }, () => `
      <article>
        <span class="g3">yesterday</span>
        <div class="a3s aiL">Earlier sign-in request</div>
      </article>
    `).join('')}
    <article>
      <span class="g3">1 min ago</span>
      <div class="a3s aiL">Your verification code is 483921</div>
    </article>
  `, 'https://mail.google.com/mail/u/0/');
  try {
    const scan = api.scanDocument(dom.window.document, 'mail.google.com', now);
    assert.equal(scan.messages.length, 1);
    assert.match(scan.messages[0].body, /483921/);
  } finally {
    dom.window.close();
  }
});

test('Webmail keeps the four newest expanded messages across conversation orders', () => {
  const now = Date.now();
  const cases = [
    ['mail.google.com', 'class="a3s aiL"', [5, 4, 3, 2, 1]],
    ['outlook.live.com', 'aria-label="Message body"', [1, 2, 3, 4, 5]],
    ['outlook.live.com', 'aria-label="Message body"', [5, 4, 3, 2, 1]],
    ['mail.proton.me', 'data-testid="message-content:body"', [5, 4, 3, 2, 1]],
    ['mail.yahoo.com', 'data-test-id="message-view-body-content"', [1, 2, 3, 4, 5]]
  ];
  for (const [host, bodyAttributes, ages] of cases) {
    const { dom, api } = loadWebmail(ages.map(age => `
      <article>
        <time class="g3">${host === 'mail.google.com' ? 1 : age} min ago</time>
        <div ${bodyAttributes}>Sign-in request ${age}</div>
      </article>
    `).join(''), `https://${host}/`);
    try {
      const scan = api.scanDocument(dom.window.document, host, now);
      assert.deepEqual(Array.from(scan.messages, msg => msg.body), [1, 2, 3, 4].map(age => `Sign-in request ${age}`), host);
    } finally {
      dom.window.close();
    }
  }
});

test('Fastmail JMAP local connector works without backend servers', async () => {
  const prior = { chrome: globalThis.chrome, fetch: globalThis.fetch };
  const stored = { localApiAccounts: [] };
  globalThis.chrome = {
    permissions: { request: async () => true },
    storage: {
      local: {
        get: async () => stored,
        set: async value => Object.assign(stored, value)
      }
    }
  };
  globalThis.fetch = async url => {
    if (url.endsWith('/jmap/session')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ username: 'user@fastmail.com', apiUrl: 'https://api.fastmail.com/jmap/api/', primaryAccounts: { 'urn:ietf:params:jmap:mail': 'u123' } })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        methodResponses: [
          ['Email/query', { ids: ['e1'] }, 'q0'],
          ['Email/get', {
            list: [{
              id: 'e1',
              from: [{ name: 'GitHub', email: 'noreply@github.com' }],
              subject: 'GitHub verification code',
              receivedAt: new Date().toISOString(),
              textBody: [{ partId: 'p1' }],
              htmlBody: [],
              bodyValues: { p1: { value: 'Your GitHub code is 849201' } }
            }]
          }, 'g0']
        ]
      })
    };
  };
  try {
    const { connectLocalProvider, scanLocalMail } = await import(`../src/local-mail.js?fm=${Math.random()}`);
    const connected = await connectLocalProvider({ provider: 'fastmail_jmap', apiToken: 'fmu1-test' });
    assert.equal(connected.account.email, 'user@fastmail.com');
    const scan = await scanLocalMail({ selected: `local:${connected.account.id}` });
    assert.equal(scan.messages.length, 1);
    assert.equal(scan.messages[0].accountProvider, 'fastmail');
    assert.match(scan.messages[0].body, /849201/);
  } finally {
    Object.assign(globalThis, prior);
  }
});

test('CodeSnapWebmail activates on iCloud Mail after SPA navigation from icloud.com/ to icloud.com/mail/', async () => {
  const dom = new JSDOM('<html><body><main role="main"></main></body></html>', { url: 'https://www.icloud.com/', runScripts: 'outside-only' });
  const listeners = [];
  const runtimeMessages = [];
  dom.window.chrome = {
    runtime: {
      id: 'ongiekgidmkffdhgmjmlnjjgoggojoak',
      onMessage: { addListener(fn) { listeners.push(fn); } },
      sendMessage: async msg => {
        runtimeMessages.push(msg);
        if (msg.type === 'GET_WEBMAIL_ENABLED') return { enabled: true };
        return { status: 'ok' };
      }
    }
  };
  try {
    dom.window.eval(webmailSource);
    await new Promise(r => setTimeout(r, 20));
    assert.equal(runtimeMessages.some(m => m.type === 'GET_WEBMAIL_ENABLED'), false);

    // Simulate SPA route transition to /mail/ and message DOM render
    dom.window.history.pushState({}, '', '/mail/');
    dom.window.document.querySelector('main').innerHTML = `
      <article>
        <h1>Apple Verification</h1>
        <time>just now</time>
        <div>Your verification code is 774102</div>
      </article>
    `;
    await new Promise(r => setTimeout(r, 40));
    assert.ok(runtimeMessages.some(m => m.type === 'GET_WEBMAIL_ENABLED'));

    let scanReply;
    for (const fn of listeners) fn({ type: 'SCAN_WEBMAIL' }, {}, res => { scanReply = res; });
    assert.equal(scanReply?.ok, true);
    assert.equal(scanReply?.provider, 'icloud');
    assert.match(scanReply?.messages?.[0]?.body ?? '', /774102/);
  } finally {
    dom.window.close();
  }
});

test('CodeSnapWebmail reads Fastmail web-tab messages and surfaces unread row hints', () => {
  const now = Date.now();
  const { dom, api } = loadWebmail(`
    <div class="v-AppSwitcher"><span title="user@fastmail.com">Fastmail</span></div>
    <div class="v-Thread">
      <div class="v-Thread-title"><h1>GitHub verification code</h1></div>
      <div class="v-MessageCard is-expanded">
        <div class="v-MessageCard-header">
          <div class="v-MessageCard-contents">
            <div class="v-MessageCard-fromAndPreview">
              <h2 class="v-MessageCard-from" title="noreply@github.com">GitHub</h2>
            </div>
            <div class="v-MessageCard-timeToActions">
              <div class="v-MessageCard-time">2 min ago</div>
            </div>
          </div>
        </div>
        <div class="v-Message-body">Your GitHub code is 849201. <a href="https://github.com/verify?token=abc123456789">Verify</a></div>
      </div>
    </div>
    <ul>
      <li class="v-MailboxItem u-list-item is-unread">
        <a class="u-list-link" href="#">
          <span class="v-MailboxItem-from" title="noreply@github.com">GitHub</span>
          <span class="v-MailboxItem-subject">GitHub verification code</span>
          <span class="v-MailboxItem-preview">Your code is 849201</span>
          <span class="v-MailboxItem-time">yesterday</span>
        </a>
      </li>
      <li class="v-MailboxItem u-list-item is-unread">
        <a class="u-list-link" href="#">
          <span class="v-MailboxItem-from" title="noreply@github.com">GitHub</span>
          <span class="v-MailboxItem-subject">GitHub verification code</span>
          <span class="v-MailboxItem-preview">Your code is 849201</span>
          <span class="v-MailboxItem-time">2 min ago</span>
        </a>
      </li>
    </ul>
  `, 'https://app.fastmail.com/mail/Inbox/');
  try {
    const scan = api.scanDocument(dom.window.document, 'app.fastmail.com', now);
    assert.equal(scan.provider, 'fastmail');
    assert.equal(scan.accountEmail, 'user@fastmail.com');
    assert.equal(scan.messages.length, 2);
    assert.equal(scan.messages[0].subject, 'GitHub verification code');
    assert.equal(scan.messages[0].from, 'GitHub');
    assert.match(scan.messages[0].body, /849201/);
    assert.equal(scan.messages[0].links[0].url, 'https://github.com/verify?token=abc123456789');
    assert.equal(scan.unreadHints.length, 1);
    assert.equal(scan.unreadHints[0].subject, 'GitHub verification code');
  } finally {
    dom.window.close();
  }
});

test('CodeSnapWebmail reads AOL Mail messages and surfaces unread row hints', () => {
  const now = Date.now();
  const { dom, api } = loadWebmail(`
    <div data-test-id="account-menu-email">user@aol.com</div>
    <h1 data-test-id="message-group-subject">GitHub verification code</h1>
    <span data-test-id="message-from">noreply@github.com</span>
    <span data-test-id="message-date">2 min ago</span>
    <div data-test-id="message-view-body-content">Your GitHub code is 849201. <a href="https://github.com/verify?token=abc123456789">Verify</a></div>
    <div data-test-id="message-list-item">
      <span data-test-id="senders-span">GitHub</span>
      <span data-test-id="message-subject">GitHub verification code</span>
      <span data-test-id="snippet">Your code is 849201</span>
      <span data-test-id="time">yesterday</span>
      <span data-test-id="unread-indicator"></span>
    </div>
    <div data-test-id="message-list-item">
      <span data-test-id="senders-span">GitHub</span>
      <span data-test-id="message-subject">GitHub verification code</span>
      <span data-test-id="snippet">Your code is 849201</span>
      <span data-test-id="time">2 min ago</span>
      <span data-test-id="unread-indicator"></span>
    </div>
  `, 'https://mail.aol.com/d/folders/1');
  try {
    const scan = api.scanDocument(dom.window.document, 'mail.aol.com', now);
    assert.equal(scan.provider, 'aol');
    assert.equal(scan.accountEmail, 'user@aol.com');
    assert.equal(scan.messages.length, 2);
    assert.equal(scan.messages[0].subject, 'GitHub verification code');
    assert.equal(scan.messages[0].from, 'noreply@github.com');
    assert.match(scan.messages[0].body, /849201/);
    assert.equal(scan.messages[0].links[0].url, 'https://github.com/verify?token=abc123456789');
    assert.equal(scan.unreadHints.length, 1);
    assert.equal(scan.unreadHints[0].subject, 'GitHub verification code');
  } finally {
    dom.window.close();
  }
});

test('unwrapLink resolves Google, SafeLinks, Yahoo and GMX redirectors and rejects unsafe targets', () => {
  const { api, dom } = loadWebmail('<html></html>', 'https://example.com/');
  try {
    // Google /url with the q parameter and the url parameter
    assert.equal(
      api.unwrapLink('https://www.google.com/url?q=https%3A%2F%2Fexample.com%2Fverify%3Ftoken%3Dabc'),
      'https://example.com/verify?token=abc',
    );
    assert.equal(
      api.unwrapLink('https://google.com/url?url=https%3A%2F%2Fexample.com%2Fverify'),
      'https://example.com/verify',
    );

    // Outlook SafeLinks wrapper
    assert.equal(
      api.unwrapLink('https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Flinear.app%2Fverify&data=05'),
      'https://linear.app/verify',
    );

    // Yahoo redirectUrl and GMX redirectUrl / url / u parameters
    assert.equal(
      api.unwrapLink('https://mail.yahoo.com/d/folders/1?redirectUrl=https%3A%2F%2Fexample.com%2Fyahoo-target'),
      'https://example.com/yahoo-target',
    );
    assert.equal(
      api.unwrapLink('https://deref-gmx.com/mail/client/link?url=https%3A%2F%2Fexample.com%2Fgmx-target'),
      'https://example.com/gmx-target',
    );
    assert.equal(
      api.unwrapLink('https://deref-mail.com/mail/client/link?u=https%3A%2F%2Fexample.com%2Fu-target'),
      'https://example.com/u-target',
    );

    // A plain non-redirector URL passes through untouched
    assert.equal(api.unwrapLink('https://example.com/plain'), 'https://example.com/plain');

    // Nested redirectors are followed to the final destination
    const inner = `https://na01.safelinks.protection.outlook.com/?url=${encodeURIComponent('https://example.com/verify')}`;
    assert.equal(
      api.unwrapLink(`https://www.google.com/url?q=${encodeURIComponent(inner)}`),
      'https://example.com/verify',
    );

    // Unsafe targets are rejected
    assert.equal(api.unwrapLink('https://www.google.com/url?q=http%3A%2F%2Finsecure.example.com%2F'), null);
    assert.equal(api.unwrapLink('javascript:alert(1)'), null);
    assert.equal(api.unwrapLink('not a url'), null);
    assert.equal(api.unwrapLink('http://example.com/plain'), null);
  } finally {
    dom.window.close();
  }
});

test('CodeSnapWebmail reads GMX / Mail.com messages and unwraps deref links', () => {
  const now = Date.now();
  const { dom, api } = loadWebmail(`
    <div class="page-body">
      <span aria-label="user@gmx.net"></span>
      <div role="main">
        <article>
          <h1>GitHub verification code</h1>
          <span title="noreply@github.com">GitHub</span>
          <time>2 min ago</time>
          <div>Your GitHub code is 849201. <a href="https://deref-gmx.com/?redirectUrl=https%3A%2F%2Fgithub.com%2Fverify%3Ftoken%3Dabc123456789">Verify</a></div>
          <iframe srcdoc="<p>Your GitHub code is 849201.</p>"></iframe>
        </article>
      </div>
      <table>
        <tr data-component="MessageListRow" aria-label="Unread message from GitHub">
          <td><span title="noreply@github.com">GitHub</span></td>
          <td><a href="#">GitHub verification code</a></td>
          <td><time>yesterday</time></td>
        </tr>
        <tr data-component="MessageListRow" aria-label="Unread message from GitHub">
          <td><span title="noreply@github.com">GitHub</span></td>
          <td><a href="#">GitHub verification code</a></td>
          <td><time>2 min ago</time></td>
        </tr>
      </table>
    </div>
  `, 'https://3c.gmx.net/mail/inbox');
  try {
    const scan = api.scanDocument(dom.window.document, '3c.gmx.net', now);
    assert.equal(scan.provider, 'gmx');
    assert.equal(scan.accountEmail, 'user@gmx.net');
    assert.equal(scan.messages.length, 2);
    assert.match(scan.messages[0].body, /849201/);
    assert.equal(scan.messages[0].links[0].url, 'https://github.com/verify?token=abc123456789');
    assert.equal(scan.unreadHints.length, 1);
    assert.equal(scan.unreadHints[0].subject, 'GitHub verification code');
  } finally {
    dom.window.close();
  }
});

test('CodeSnapWebmail.unwrapLink and the library unwrapLink agree on the same inputs', async () => {
  const { unwrapLink: libUnwrap } = await import('../lib/index.js');
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://mail.google.com/', runScripts: 'outside-only' });
  dom.window.eval(webmailSource);
  const api = dom.window.CodeSnapWebmail;
  const battery = [
    'https://www.google.com/url?q=https://github.com/session',
    'https://google.com/url?url=https%3A%2F%2Fexample.com%2Fverify',
    'https://na01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexample.com%2Fverify&data=00',
    'https://na01.safelinks.protection.outlook.com/?data=00',
    'https://deref-gmx.com/mail/client/link?url=https%3A%2F%2Fexample.com%2Fgmx-target',
    'https://deref-mail.com/mail/client/link?u=https%3A%2F%2Fexample.com%2Fu-target',
    'https://mail.yahoo.com/d/folders/1/messages/2?redirectUrl=https%3A%2F%2Fnotion.so%2Fconfirm',
    'https://example.com/plain',
    'https://example.com/a?b=1',
    'https://www.google.com/url?q=http%3A%2F%2Finsecure.example.com%2F',
    'http://example.com/plain',
    'javascript:alert(1)',
    'ftp://example.com/x',
    'not a url'
  ];
  // Nested redirectors: wrap a destination in a Google redirect `hops` times.
  const wrap = (url, hops) => hops ? wrap(`https://www.google.com/url?q=${encodeURIComponent(url)}`, hops - 1) : url;
  const safeLink = `https://na01.safelinks.protection.outlook.com/?url=${encodeURIComponent('https://example.com/verify')}`;
  battery.push(
    wrap(safeLink, 1),
    wrap('https://example.com/five', 5),
    wrap('https://example.com/six', 6),
    wrap('http://insecure.example.com/', 2),
    wrap('javascript:alert(1)', 2),
  );
  try {
    for (const raw of battery) {
      assert.equal(api.unwrapLink(raw), libUnwrap(raw), `mismatch for ${raw}`);
    }
  } finally {
    dom.window.close();
  }
});
