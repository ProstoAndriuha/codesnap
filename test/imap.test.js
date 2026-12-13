import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import tls from 'node:tls';
import {
  IMAP_PROVIDERS,
  ImapClient,
  ImapError,
  resolveImapServer,
  buildSearchCriteria,
  parseHeaders,
  decodeMimeHeader,
  parseRfc822Message,
  readImapMailbox,
  fetchImapVerification
} from '../lib/index.js';

const TLS_KEY = `-----BEGIN PRIVATE KEY-----
MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQDLlS57Xv7WLLBC
yWQyAST4nvdZNh08nXVxinaKX3rSQiQWtuwQSgLCODs1MOGb58x9Sh2BNBtAxmlP
dy7BWyVijYJ4RisTBBamY2NgYM0mUuABu7/hHIDWSPkJHN/9h+MKnebSzwy6zD73
hwbcIJvtKmmkK52jLcwchYad2eQ4+Yze5ouoOFVWAikMCSUMX9obqwKk/KXxQyG9
IlI6Y6LMEcJJTdyvUqKyYfEYRI/bahzWjSW7QdR3hh+8RG4kjrxoNKkACHTGPEwQ
Jhzjz6s3o5mZWRwxiOYAF1eZM72zaH7b3lfIWoxOTRMu5x8xxKu0Kzg+E2YkKiiG
SXhQ925hAgMBAAECggEAX/6vpMfV5Tq8QDnDT5rfioY2vu+32Imsw8WVAMll2jgK
2VUWudWUOG2YaYvrjf6+m0Nz5yUhRqloJeredpkaZz6vyzPXAsf2QC30QZFTmuMQ
MnEL2MN+csyE9UmSyvMk2TA8k6HC8F/3vvMCBpEvxSSvHJTeZ3/kU3yYzdzc8wnN
E3Vk5blDRSqEJ9hsCb2Z+KzqQxQcvWrEffkl+83knl3XUeFkUkdEfHWnRYhunBNM
UR887bIxf9R0ks+GcpSliMAdEXrkem+uX/ELLbSTiZEVxqlFq2SE4Dih2YhfFTT0
PkQzfUKfPhMhX0EIClZ7YxfJjwWNYCk2xsrWYpAS2wKBgQD00HOcPxpjn4Xh5n1e
qyoJoigLihLBSqApydHzFGpSgtSJ1HsT9JoYb/DcumlIRHqixd5SjRSEwgyv8tNb
dYnYuDi0wi9RbjR8RqDBQNXsGqZcA58q3u45s5ZIUrD4ebTHEQ9HL06oO2rgkczT
MOw8vvNMxGlQL0BvxUec+D8g9wKBgQDU4nPG+IBWwCzuEZSj0Bmr48Kv7ZNhJPk3
HFgSdm81rwKHt4q7NmGd5BnbuPBTA2mhldEIpYmoLt7G8BDJ5gVOin9RHTR3eHQH
V/eP1CK0kg0Uw0jR/aL1hjpSLCcvMwhyxXDyY96o23Sh5B1wMpyy7KBZIjueLdHq
9KU2y7htZwKBgF+JJUSZH4w3CYEheFVESHBf9m6iYDVMEPqdxq+sjN1MLvLml20v
LB9TN9R7bnCEQLNasirW4WX5cAgNo8tyL+wB4CcyDFMjxZml2j/wNEsiDz+jLi8F
tkOQQJpSorski5aPor2tyW0/WrLuUtcrpVUDU2Dm2Q4wkl3Lx+mKut/7AoGAFvMG
mieF5lQ3Q77fcD1p1w7pmP+aiLlsqFVE5VChMn9YXXsa2I3HPjct1nL8bWaLx6CX
9T+rNFdBKt8MYEeMwOfLS9pDIrH4iCYiiP3Mc/zeriNTQVf/bkp3FQ6vdrYgrga8
41SC1185Fo654bODEwLRUmqPVMEJxTN0cBDMI/cCgYEAhGj0uqESRJOHdXHz2OPM
OuFDNa7+b+G3/jxwyKHgoZ4I40ub6fLNjKsvFN9MXvHj5vE/ayV/uTBdjleoYgt5
ZgLtiusH72ymO/Op7tx1KNdrIJRpsL0dvIXqnmIGPxoCYMLDh6Fkf3TUKiDCEJ84
AEeMUfixX1GKsvNhcMG52EU=
-----END PRIVATE KEY-----`;

const TLS_CERT = `-----BEGIN CERTIFICATE-----
MIIDJzCCAg+gAwIBAgIUTqG4IiOMlsi8JsekMQR4AwOrcVwwDQYJKoZIhvcNAQEL
BQAwFDESMBAGA1UEAwwJbG9jYWxob3N0MCAXDTI2MTIxMjA3MTAxNloYDzIxMjYx
MTE4MDcxMDE2WjAUMRIwEAYDVQQDDAlsb2NhbGhvc3QwggEiMA0GCSqGSIb3DQEB
AQUAA4IBDwAwggEKAoIBAQDLlS57Xv7WLLBCyWQyAST4nvdZNh08nXVxinaKX3rS
QiQWtuwQSgLCODs1MOGb58x9Sh2BNBtAxmlPdy7BWyVijYJ4RisTBBamY2NgYM0m
UuABu7/hHIDWSPkJHN/9h+MKnebSzwy6zD73hwbcIJvtKmmkK52jLcwchYad2eQ4
+Yze5ouoOFVWAikMCSUMX9obqwKk/KXxQyG9IlI6Y6LMEcJJTdyvUqKyYfEYRI/b
ahzWjSW7QdR3hh+8RG4kjrxoNKkACHTGPEwQJhzjz6s3o5mZWRwxiOYAF1eZM72z
aH7b3lfIWoxOTRMu5x8xxKu0Kzg+E2YkKiiGSXhQ925hAgMBAAGjbzBtMB0GA1Ud
DgQWBBQ9X62CgSb9mXs0KapaTdisctcGJTAfBgNVHSMEGDAWgBQ9X62CgSb9mXs0
KapaTdisctcGJTAPBgNVHRMBAf8EBTADAQH/MBoGA1UdEQQTMBGCCWxvY2FsaG9z
dIcEfwAAATANBgkqhkiG9w0BAQsFAAOCAQEANbSCfMBqw/cD6T1tUF3Kdr8xZeq9
NGSDUeiBX69KukM1er8+4iVFxu/FMEgVlxaQM6cR2Iu+IKmyxTJegGfi62cF3S07
pagf4CYPtohR/8oJVzu/xt9iwUjRknJQoSge+7aZ8cqjEc1lUKXobBwxMZd9rlJW
cflbYyoqPEfI6tEp0iX2yAFmRfeGOMpqtzRucoA1DblFsesmZvLImwsoRM8AEzrQ
ifrf/D8OU/qjnOQkSeDc2mjP+mpsKbXZV/+LjorZi1BWypnymknAKu3gy8A+O6T+
8FGfNM98El7uH2+GEcH/AeptHh5/uryzFjz7dyX3HRy3bs9ykR7Z84bUlQ==
-----END CERTIFICATE-----`;

const SAMPLE_EML = [
  'From: GitHub <noreply@github.com>',
  'To: dev@example.com',
  'Subject: =?UTF-8?B?0JrQvtC0INC/0L7QtNGC0LLQtdGA0LbQtNC10L3QuNGP?=',
  'Date: Tue, 01 Dec 2026 10:00:00 +0000',
  'Message-ID: <otp-1@github.com>',
  'X-Folded: first line',
  ' second line',
  'MIME-Version: 1.0',
  'Content-Type: multipart/alternative; boundary="b1"',
  '',
  '--b1',
  'Content-Type: text/plain; charset=utf-8',
  'Content-Transfer-Encoding: quoted-printable',
  '',
  'Your verification code is 482913=2E',
  '--b1',
  'Content-Type: text/html; charset=utf-8',
  'Content-Transfer-Encoding: base64',
  '',
  Buffer.from('<p>Your code is <b>482913</b></p>').toString('base64'),
  '--b1--',
  ''
].join('\r\n');

const MESSAGES = [{ seq: 1, uid: 101, raw: SAMPLE_EML }];

function parseQuotedArgs(args) {
  const values = [];
  const pattern = /"((?:\\.|[^"])*)"/g;
  let match;
  while ((match = pattern.exec(args))) values.push(match[1].replace(/\\(.)/g, '$1'));
  return values;
}

function createMockImapServer({
  user = 'dev@example.com',
  password = 'app-password',
  messages = MESSAGES,
  received = [],
  secure = false
} = {}) {
  const handler = socket => {
    socket.write('* OK [CAPABILITY IMAP4rev1] mock IMAP ready\r\n');
    let buffer = '';
    socket.on('data', chunk => {
      buffer += chunk.toString('utf8');
      let index;
      while ((index = buffer.indexOf('\r\n')) !== -1) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        received.push(line);
        handleCommand(socket, line, { user, password, messages });
      }
    });
    socket.on('error', () => {});
  };
  return secure ? tls.createServer({ key: TLS_KEY, cert: TLS_CERT }, handler) : net.createServer(handler);
}

function handleCommand(socket, line, { user, password, messages }) {
  const match = /^(\S+) (\S+)(?: (.*))?$/.exec(line);
  if (!match) return;
  const [, tag, rawCommand, args = ''] = match;
  const command = rawCommand.toUpperCase();

  if (command === 'LOGIN') {
    const [loginUser, loginPassword] = parseQuotedArgs(args);
    if (loginUser === user && loginPassword === password) {
      socket.write(`${tag} OK LOGIN completed\r\n`);
    } else {
      socket.write(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n`);
    }
  } else if (command === 'SELECT') {
    socket.write(`* ${messages.length} EXISTS\r\n`);
    socket.write('* OK [UIDVALIDITY 7] UIDs valid\r\n');
    socket.write('* OK [UNSEEN 1] First unseen\r\n');
    socket.write(`${tag} OK [READ-WRITE] SELECT completed\r\n`);
  } else if (command === 'SEARCH') {
    socket.write(`* SEARCH ${messages.map(message => message.seq).join(' ')}\r\n`);
    socket.write(`${tag} OK SEARCH completed\r\n`);
  } else if (command === 'FETCH') {
    const ids = args.split(' ')[0].split(',').map(Number);
    for (const seq of ids) {
      const message = messages.find(item => item.seq === seq);
      if (!message) continue;
      if (/BODY(?:\.PEEK)?\[\]/.test(args)) {
        const raw = Buffer.from(message.raw, 'utf8');
        socket.write(Buffer.concat([
          Buffer.from(`* ${seq} FETCH (UID ${message.uid} BODY[] {${raw.length}}\r\n`, 'utf8'),
          raw,
          Buffer.from(')\r\n', 'utf8')
        ]));
      } else if (/HEADER\.FIELDS/.test(args)) {
        const headerText = `${message.raw.split(/\r?\n\r?\n/)[0]}\r\n\r\n`;
        const header = Buffer.from(headerText, 'utf8');
        socket.write(Buffer.concat([
          Buffer.from(`* ${seq} FETCH (UID ${message.uid} BODY[HEADER.FIELDS (FROM SUBJECT DATE MESSAGE-ID)] {${header.length}}\r\n`, 'utf8'),
          header,
          Buffer.from(')\r\n', 'utf8')
        ]));
      } else if (/BODY(?:\.PEEK)?\[TEXT\]/.test(args)) {
        const body = Buffer.from(message.raw.split(/\r?\n\r?\n/).slice(1).join('\r\n\r\n'), 'utf8');
        socket.write(Buffer.concat([
          Buffer.from(`* ${seq} FETCH (UID ${message.uid} BODY[TEXT] {${body.length}}\r\n`, 'utf8'),
          body,
          Buffer.from(')\r\n', 'utf8')
        ]));
      }
    }
    socket.write(`${tag} OK FETCH completed\r\n`);
  } else if (command === 'LOGOUT') {
    socket.write(`* BYE mock logging out\r\n${tag} OK LOGOUT completed\r\n`);
    socket.end();
  } else if (command === 'CAPABILITY') {
    socket.write(`* CAPABILITY IMAP4rev1\r\n${tag} OK CAPABILITY completed\r\n`);
  } else {
    socket.write(`${tag} BAD Unsupported command\r\n`);
  }
}

async function startMock(options = {}) {
  const received = [];
  const server = createMockImapServer({ ...options, received });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    server,
    received,
    port: server.address().port,
    close: () => new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections?.();
    })
  };
}

test('IMAP provider presets plus custom host/port resolution', () => {
  assert.deepEqual(resolveImapServer('gmail'), { host: 'imap.gmail.com', port: 993 });
  assert.deepEqual(resolveImapServer('yandex'), { host: 'imap.yandex.ru', port: 993 });
  assert.deepEqual(resolveImapServer('mailru'), { host: 'imap.mail.ru', port: 993 });
  assert.deepEqual(resolveImapServer('yahoo'), { host: 'imap.mail.yahoo.com', port: 993 });
  assert.deepEqual(resolveImapServer('icloud'), { host: 'imap.mail.me.com', port: 993 });
  assert.deepEqual(resolveImapServer('rambler'), { host: 'imap.rambler.ru', port: 993 });
  assert.equal(IMAP_PROVIDERS.gmail.host, 'imap.gmail.com');
  assert.deepEqual(
    resolveImapServer({ provider: 'gmail', host: 'mail.example.com', port: 1993 }),
    { host: 'mail.example.com', port: 1993 }
  );
  assert.deepEqual(resolveImapServer({ host: 'imap.custom.test' }), { host: 'imap.custom.test', port: 993 });
  assert.throws(() => resolveImapServer({}), /Unknown IMAP provider/);
  assert.throws(() => resolveImapServer({ host: 'h', port: 0 }), /Invalid IMAP port/);
});

test('IMAP search criteria builder quotes values and formats dates', () => {
  assert.equal(buildSearchCriteria(), 'ALL');
  assert.equal(buildSearchCriteria('UNSEEN'), 'UNSEEN');
  assert.equal(
    buildSearchCriteria({ unseen: true, since: '2026-12-01', from: 'GitHub <noreply@github.com>' }),
    'UNSEEN SINCE 01-Dec-2026 FROM "GitHub <noreply@github.com>"'
  );
  assert.throws(() => buildSearchCriteria({ from: 'bad\r\nvalue' }), /CR or LF/);
});

test('parseRfc822Message decodes headers, multipart text/html and folded headers', () => {
  const parsed = parseRfc822Message(SAMPLE_EML);
  assert.equal(parsed.from, 'GitHub <noreply@github.com>');
  assert.equal(parsed.subject, 'Код подтверждения');
  assert.equal(parsed.headers['x-folded'], 'first line second line');
  assert.equal(parsed.messageId, '<otp-1@github.com>');
  assert.match(parsed.text, /Your verification code is 482913\./);
  assert.match(parsed.html, /<b>482913<\/b>/);
  assert.deepEqual(parsed.attachments, []);
  assert.equal(parseHeaders('Subject: one\r\n\t two').subject, 'one two');
  assert.equal(decodeMimeHeader('=?UTF-8?Q?Hello_=D0=BC=D0=B8=D1=80?='), 'Hello мир');
});

test('ImapClient talks IMAP4rev1 to a mock server: LOGIN, SELECT, SEARCH, FETCH, LOGOUT', async () => {
  const mock = await startMock();
  try {
    const client = new ImapClient({ host: '127.0.0.1', port: mock.port, secure: false, timeout: 5000 });
    await client.connect();
    await client.login('dev@example.com', 'app-password');
    const selected = await client.select('INBOX');
    assert.equal(selected.exists, 1);
    assert.equal(selected.unseen, 1);
    assert.equal(selected.uidValidity, 7);

    const ids = await client.search({ unseen: true, since: '2026-12-01' });
    assert.deepEqual(ids, [1]);
    assert.ok(mock.received.includes('A3 SEARCH UNSEEN SINCE 01-Dec-2026'), mock.received.join('\n'));

    const [headersOnly] = await client.fetch(ids, { headers: true });
    assert.equal(headersOnly.uid, 101);
    assert.match(headersOnly.headerText, /^From: GitHub/);
    assert.equal(headersOnly.raw, undefined);

    const [full] = await client.fetch(ids, { body: true });
    assert.equal(full.uid, 101);
    assert.equal(full.raw, SAMPLE_EML);

    await client.logout();
  } finally {
    await mock.close();
  }
});

test('ImapClient surfaces authentication failures as ImapError', async () => {
  const mock = await startMock();
  try {
    const client = new ImapClient({ host: '127.0.0.1', port: mock.port, secure: false, timeout: 5000 });
    await client.connect();
    await assert.rejects(
      client.login('dev@example.com', 'wrong-password'),
      error => error instanceof ImapError && error.status === 'NO' && /Invalid credentials/.test(error.message)
    );
    client.close();
  } finally {
    await mock.close();
  }
});

test('readImapMailbox connects with email + App Password and returns parsed messages', async () => {
  const mock = await startMock();
  try {
    const result = await readImapMailbox({
      host: '127.0.0.1',
      port: mock.port,
      secure: false,
      email: 'dev@example.com',
      password: 'app-password',
      limit: 5,
      timeout: 5000
    });
    assert.equal(result.mailbox, 'INBOX');
    assert.equal(result.exists, 1);
    assert.equal(result.messages.length, 1);
    assert.equal(result.messages[0].uid, 101);
    assert.equal(result.messages[0].subject, 'Код подтверждения');
    assert.match(result.messages[0].text, /482913/);
    assert.match(result.messages[0].html, /482913/);
  } finally {
    await mock.close();
  }
});

test('fetchImapVerification extracts the OTP from the newest mailbox message', async () => {
  const mock = await startMock();
  try {
    const result = await fetchImapVerification({
      host: '127.0.0.1',
      port: mock.port,
      secure: false,
      email: 'dev@example.com',
      password: 'app-password',
      origin: 'https://github.com',
      timeout: 5000
    });
    assert.equal(result.code, '482913');
    assert.equal(result.message?.uid, 101);
    assert.deepEqual(result.server, { host: '127.0.0.1', port: mock.port });
  } finally {
    await mock.close();
  }
});

test('ImapClient supports IMAP over TLS (node:tls) against a local TLS mock server', async () => {
  const mock = await startMock({ secure: true });
  try {
    const client = new ImapClient({
      host: '127.0.0.1',
      port: mock.port,
      secure: true,
      tlsOptions: { rejectUnauthorized: false },
      timeout: 5000
    });
    await client.connect();
    await client.login('dev@example.com', 'app-password');
    const selected = await client.select('INBOX');
    assert.equal(selected.exists, 1);
    const [message] = await client.fetch([1], { body: true });
    assert.equal(message.uid, 101);
    await client.logout();
  } finally {
    await mock.close();
  }
});
