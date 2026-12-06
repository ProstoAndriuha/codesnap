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
