import test from 'node:test';
import assert from 'node:assert/strict';
import { extractVerification, fetchMailHogMessages, fetchMailpitMessages } from '../lib/index.js';

const MAILPIT_LIST = {
  total: 2,
  messages: [
    {
      ID: 'msg-1',
      From: { Name: 'Example App', Address: 'noreply@example.com' },
      To: [{ Name: 'Dev', Address: 'dev@example.com' }],
      Subject: 'Your verification code',
      Created: '2026-12-12T10:00:00Z'
    },
    {
      ID: 'msg-2',
      From: { Name: 'Other', Address: 'noreply@other.com' },
      To: [{ Name: 'Someone', Address: 'someone@example.com' }],
      Subject: 'Not for dev',
      Created: '2026-12-12T09:00:00Z'
    }
  ]
};

const MAILPIT_DETAIL = {
  ID: 'msg-1',
  From: { Name: 'Example App', Address: 'noreply@example.com' },
  To: [{ Name: 'Dev', Address: 'dev@example.com' }],
  Subject: 'Your verification code',
  Date: '2026-12-12T10:00:00Z',
  Text: 'Your verification code is 482913.',
  HTML: '<p>Your verification code is <b>482913</b>.</p>'
};

function mockFetch(handler) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push(String(url));
    return handler(String(url), init);
  };
  return {
    calls,
    restore() {
      globalThis.fetch = original;
    }
  };
}

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data
  };
}

test('fetchMailpitMessages normalizes messages, filters by recipient, and feeds extractVerification', async () => {
  const mock = mockFetch(url => {
    if (url.includes('/api/v1/messages')) return jsonResponse(MAILPIT_LIST);
    if (url.endsWith('/api/v1/message/msg-1')) return jsonResponse(MAILPIT_DETAIL);
    throw new Error(`unexpected URL ${url}`);
  });
  try {
    const messages = await fetchMailpitMessages({ baseUrl: 'http://mailpit.test/', to: 'DEV@example.com', limit: 5 });
    assert.deepEqual(mock.calls, [
      'http://mailpit.test/api/v1/messages?limit=5',
      'http://mailpit.test/api/v1/message/msg-1'
    ]);
    assert.deepEqual(messages, [
      {
        id: 'msg-1',
        from: 'Example App <noreply@example.com>',
        subject: 'Your verification code',
        body: 'Your verification code is 482913.',
        html: '<p>Your verification code is <b>482913</b>.</p>',
        timestamp: Date.parse('2026-12-12T10:00:00Z')
      }
    ]);
    assert.equal(extractVerification(messages[0], { origin: 'https://example.com' }).code, '482913');
  } finally {
    mock.restore();
  }
});

test('fetchMailpitMessages tolerates missing text and HTML bodies', async () => {
  const mock = mockFetch(url => {
    if (url.includes('/api/v1/messages')) {
      return jsonResponse({ messages: [{ ID: 'msg-3', To: [{ Address: 'dev@example.com' }] }] });
    }
    return jsonResponse({ ID: 'msg-3', Subject: 'No body', Date: 'not-a-date' });
  });
  try {
    const messages = await fetchMailpitMessages({ baseUrl: 'http://mailpit.test' });
    assert.equal(messages.length, 1);
    assert.equal(messages[0].body, '');
    assert.equal(messages[0].html, '');
    assert.equal('timestamp' in messages[0], false);
  } finally {
    mock.restore();
  }
});

test('fetchMailpitMessages reports unreachable servers with a clear error', async () => {
  const mock = mockFetch(() => {
    throw new TypeError('fetch failed');
  });
  try {
    await assert.rejects(
      fetchMailpitMessages({ baseUrl: 'http://mailpit.test', limit: 2 }),
      /Mailpit is unreachable at http:\/\/mailpit\.test\/api\/v1\/messages\?limit=2/
    );
  } finally {
    mock.restore();
  }
});

test('fetchMailpitMessages rejects non-OK HTTP responses', async () => {
  const mock = mockFetch(() => jsonResponse({}, 503));
  try {
    await assert.rejects(fetchMailpitMessages({ baseUrl: 'http://mailpit.test' }), /Mailpit request failed.*503/);
  } finally {
    mock.restore();
  }
});

test('fetchMailHogMessages normalizes MIME parts and filters by recipient', async () => {
  const mailHogList = {
    total: 2,
    count: 2,
    start: 0,
    items: [
      {
        ID: 'hog-1',
        From: { Mailbox: 'noreply', Domain: 'example.com' },
        To: [{ Mailbox: 'dev', Domain: 'example.com' }],
        Content: {
          Headers: {
            From: ['Example App <noreply@example.com>'],
            To: ['Dev <dev@example.com>'],
            Subject: ['Your login code'],
            Date: ['Sat, 12 Dec 2026 10:00:00 +0000'],
            'Content-Type': ['multipart/alternative; boundary="b"']
          },
          Body: 'raw multipart body',
          MIME: {
            Parts: [
              { Headers: { 'Content-Type': ['text/plain; charset=utf-8'] }, Body: 'Your login code is 731204.' },
              { Headers: { 'Content-Type': ['text/html; charset=utf-8'] }, Body: '<p>Your login code is <b>731204</b>.</p>' }
            ]
          }
        },
        Created: '2026-12-12T10:00:00Z'
      },
      {
        ID: 'hog-2',
        From: { Mailbox: 'noreply', Domain: 'other.com' },
        To: [{ Mailbox: 'someone', Domain: 'example.com' }],
        Content: { Headers: { Subject: ['Other'] }, Body: 'Other body' },
        Created: '2026-12-12T09:00:00Z'
      }
    ]
  };
  const mock = mockFetch(() => jsonResponse(mailHogList));
  try {
    const messages = await fetchMailHogMessages({
      baseUrl: 'http://mailhog.test/',
      to: ['someone@else.com', 'dev@example.com'],
      limit: 3
    });
    assert.deepEqual(mock.calls, ['http://mailhog.test/api/v2/messages?limit=3']);
    assert.deepEqual(messages, [
      {
        id: 'hog-1',
        from: 'Example App <noreply@example.com>',
        subject: 'Your login code',
        body: 'Your login code is 731204.',
        html: '<p>Your login code is <b>731204</b>.</p>',
        timestamp: Date.parse('2026-12-12T10:00:00Z')
      }
    ]);
  } finally {
    mock.restore();
  }
});

test('fetchMailHogMessages falls back to Content.Body and tolerates missing bodies', async () => {
  const items = [
    {
      ID: 'hog-3',
      To: [{ Mailbox: 'dev', Domain: 'example.com' }],
      Content: { Headers: { Subject: ['Plain'] }, Body: 'Plain body 123456' },
      Created: '2026-12-12T08:00:00Z'
    },
    {
      ID: 'hog-4',
      To: [{ Mailbox: 'dev', Domain: 'example.com' }],
      Content: { Headers: { Subject: ['Empty'] } }
    }
  ];
  const mock = mockFetch(() => jsonResponse({ items }));
  try {
    const messages = await fetchMailHogMessages({ baseUrl: 'http://mailhog.test', to: 'dev@example.com' });
    assert.equal(messages.length, 2);
    assert.equal(messages[0].body, 'Plain body 123456');
    assert.equal(messages[0].html, '');
    assert.equal(messages[1].body, '');
    assert.equal(messages[1].html, '');
    assert.equal('timestamp' in messages[1], false);
  } finally {
    mock.restore();
  }
});

test('fetchMailHogMessages reports unreachable servers with a clear error', async () => {
  const mock = mockFetch(() => {
    throw new TypeError('fetch failed');
  });
  try {
    await assert.rejects(fetchMailHogMessages({ baseUrl: 'http://mailhog.test' }), /MailHog is unreachable/);
  } finally {
    mock.restore();
  }
});
