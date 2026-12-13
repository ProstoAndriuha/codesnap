import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { otpAfter, waitForVerification, VerificationTimeoutError } from '../lib/index.js';

const ORIGIN = 'https://github.com';

function githubCode(code, timestamp, id = `msg-${code}`) {
  return {
    id,
    from: 'GitHub <noreply@github.com>',
    subject: 'Your GitHub verification code',
    body: `Enter this verification code to sign in: ${code}.`,
    timestamp
  };
}

test('otpAfter captures startedAt right before the action and polls until a new code arrives', async () => {
  const oldMessage = githubCode('111111', Date.now() - 60_000, 'old');
  const inbox = [oldMessage];
  const contexts = [];
  let actionCalledAt = null;

  const result = await otpAfter(
    () => {
      actionCalledAt = Date.now();
      // The new email only lands in the inbox a few polls later.
      setTimeout(() => inbox.push(githubCode('482913', Date.now(), 'new')), 30);
    },
    {
      fetchMessages: context => {
        contexts.push(context);
        return [...inbox];
      },
      origin: ORIGIN,
      timeoutMs: 2_000,
      pollIntervalMs: 5
    }
  );

  assert.equal(result.code, '482913');
  assert.equal(result.message.id, 'new');
  assert.ok(result.startedAt <= actionCalledAt, 'startedAt is captured before the action runs');
  assert.ok(actionCalledAt - result.startedAt < 50);
  assert.ok(result.elapsedMs >= 0 && result.elapsedMs < 2_000);
  assert.ok(contexts.length > 1, 'fetchMessages is polled more than once');
  assert.ok(contexts.every(context => context.startedAt === result.startedAt));
  assert.ok(contexts.every(context => context.signal instanceof AbortSignal));
  assert.equal(getEventListeners(contexts.at(-1).signal, 'abort').length, 0, 'no abort listeners leak across polls');
});

test('waitForVerification returns an activation link and ignores messages older than startedAt', async () => {
  const startedAt = Date.now();
  const result = await waitForVerification({
    fetchMessages: async () => [
      githubCode('111111', startedAt - 120_000, 'old'),
      {
        id: 'link',
        from: 'Linear <notifications@mail.linear.app>',
        subject: 'Confirm your email',
        html: '<a href="https://linear.app/auth/confirm?token=abc123def456">Confirm email</a>',
        timestamp: startedAt + 10
      }
    ],
    origin: 'https://linear.app',
    startedAt,
    timeoutMs: 500,
    pollIntervalMs: 5
  });

  assert.equal(result.message.id, 'link');
  assert.equal(result.code, null);
  assert.equal(result.link?.url, 'https://linear.app/auth/confirm?token=abc123def456');
  assert.equal(result.startedAt, startedAt);
});

test('waitForVerification rejects with a clean VerificationTimeoutError when only old mail exists', async () => {
  const startedAt = Date.now();
  let calls = 0;
  await assert.rejects(
    waitForVerification({
      fetchMessages: () => {
        calls += 1;
        return [githubCode('111111', startedAt - 60_000, 'old')];
      },
      origin: ORIGIN,
      startedAt,
      timeoutMs: 60,
      pollIntervalMs: 5
    }),
    error => {
      assert.ok(error instanceof VerificationTimeoutError);
      assert.equal(error.name, 'VerificationTimeoutError');
      assert.match(error.message, /^Timed out after 60 ms waiting for a verification code or link for https:\/\/github\.com/);
      assert.equal(error.timeoutMs, 60);
      assert.equal(error.attempts, calls);
      assert.ok(error.attempts > 1);
      return true;
    }
  );
});

test('waitForVerification times out even when fetchMessages never settles and aborts its signal', async () => {
  let receivedSignal = null;
  await assert.rejects(
    waitForVerification({
      fetchMessages: ({ signal }) => {
        receivedSignal = signal;
        return new Promise(() => {});
      },
      timeoutMs: 30,
      pollIntervalMs: 5
    }),
    VerificationTimeoutError
  );
  assert.equal(receivedSignal.aborted, true);
});

test('otpAfter honours an AbortSignal during polling and before the action', async () => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(new Error('test cancelled')), 20);
  await assert.rejects(
    otpAfter(() => {}, {
      fetchMessages: () => [],
      signal: controller.signal,
      timeoutMs: 5_000,
      pollIntervalMs: 5
    }),
    /test cancelled/
  );

  let actionCalled = false;
  await assert.rejects(
    otpAfter(() => { actionCalled = true; }, {
      fetchMessages: () => [],
      signal: AbortSignal.abort()
    }),
    { name: 'AbortError' }
  );
  assert.equal(actionCalled, false);
});

test('otpAfter validates its arguments before running the action', async () => {
  let actionCalled = false;
  await assert.rejects(otpAfter(() => { actionCalled = true; }, {}), TypeError);
  await assert.rejects(otpAfter(null, { fetchMessages: () => [] }), TypeError);
  await assert.rejects(
    otpAfter(() => { actionCalled = true; }, { fetchMessages: () => [], timeoutMs: -1 }),
    RangeError
  );
  assert.equal(actionCalled, false);
});
