/**
 * codesnap-otp — Zero-dependency contextual email OTP, activation link,
 * phishing guard, and RFC 6238 TOTP / 2FA migration parser.
 *
 * Works in Node.js 20+ and modern browsers (ESM, zero runtime dependencies).
 */

export {
  CODE_MAX_AGE_SECONDS,
  SEARCH_WINDOW_SECONDS,
  SITES,
  ECOSYSTEMS,
  siteForOrigin,
  trustedOrigin,
  normalizeSender,
  senderMatches,
  rootDomainOf,
  dkimDomains,
  matchesMaskedEmail,
  subjectMatches,
  lifetimeSeconds,
  candidateIsFresh,
  isFresh,
  extractCodeCandidates,
  extractCodes,
  extractActionLinks,
  siteIdentity,
  extractWithdrawalInfo,
  rankCandidates,
  decodePunycodeLabel,
  confusableSkeleton,
  levenshteinDistance,
  checkPhishingRisk,
  unwrapLink
} from '../src/core.js';

export {
  TOTP_GRACE_SECONDS,
  normalizeClockOffset,
  extractBrandFromAccountLabel,
  extractAccountEmail,
  normalizeBase32,
  decodeBase32,
  encodeBase32,
  parseOtpAuthMigrationUri,
  extractTotpFromScannedText,
  parseTotpInput,
  generateTotpCode,
  matchAllTotpHintsForSite,
  matchTotpHintForSite,
  buildOtpAuthUri
} from '../src/totp.js';

export {
  IMAP_PROVIDERS,
  ImapError,
  ImapClient,
  resolveImapServer,
  buildSearchCriteria,
  parseHeaders,
  decodeMimeHeader,
  parseRfc822Message,
  readImapMailbox
} from './imap.js';

import {
  extractCodes,
  extractCodeCandidates,
  extractActionLinks,
  siteIdentity,
  rankCandidates
} from '../src/core.js';
import { readImapMailbox } from './imap.js';

/**
 * Convenience helper for QA / Playwright / E2E pipelines:
 * extracts the best verification code and/or activation link from a single email.
 *
 * @param {string | { from?: string, subject?: string, body?: string, html?: string, timestamp?: number, id?: string }} input
 * @param {{ origin?: string, siteId?: string, now?: number }} [options]
 */
export function extractVerification(input, options = {}) {
  const now = options.now ?? Date.now();
  const message = typeof input === 'string'
    ? { id: 'msg-1', from: '', subject: '', body: input, timestamp: now }
    : {
        id: input?.id ?? 'msg-1',
        from: input?.from ?? '',
        subject: input?.subject ?? '',
        body: input?.body ?? '',
        html: input?.html ?? '',
        timestamp: input?.timestamp ?? now
      };

  const combinedText = `${message.subject}\n${message.body}`.trim();
  const candidates = extractCodeCandidates(combinedText);
  const codes = extractCodes(combinedText);
  const identity = options.origin ? siteIdentity(options.origin) : { hostname: '', siteDomain: '', names: [] };
  const links = extractActionLinks(message, identity);

  let ranked = null;
  if (options.origin || options.siteId) {
    ranked = rankCandidates([message], {
      siteId: options.siteId ?? 'generic',
      origin: options.origin ?? '',
      now
    });
  }

  return {
    code: ranked?.candidate?.code ?? codes[0] ?? null,
    codes,
    candidates,
    link: ranked?.candidate?.link ?? links[0] ?? null,
    links,
    ranked
  };
}

/**
 * Headless mailbox helper: reads the newest messages over IMAP (email + App
 * Password, no OAuth) and returns the first verification code or activation
 * link found, newest message first.
 *
 * @param {{
 *   email: string, password: string,
 *   provider?: string, host?: string, port?: number,
 *   secure?: boolean, tlsOptions?: Record<string, unknown>, timeout?: number,
 *   mailbox?: string, search?: string | Record<string, unknown>, limit?: number,
 *   markSeen?: boolean, origin?: string, siteId?: string, now?: number
 * }} options
 */
export async function fetchImapVerification(options = {}) {
  const { origin, siteId, now = Date.now(), limit = 10, search = 'ALL', ...connection } = options;
  const mailbox = await readImapMailbox({ ...connection, limit, search });
  for (const message of [...mailbox.messages].reverse()) {
    const timestamp = Date.parse(message.date ?? '');
    const verification = extractVerification(
      {
        from: message.from,
        subject: message.subject,
        body: message.text,
        html: message.html,
        timestamp: Number.isFinite(timestamp) ? timestamp : now
      },
      { origin, siteId, now }
    );
    if (verification.code || verification.link) {
      return { ...verification, message, server: mailbox.server };
    }
  }
  return {
    code: null,
    codes: [],
    candidates: [],
    link: null,
    links: [],
    ranked: null,
    message: null,
    server: mailbox.server
  };
}

/** Rejection reason used when `waitForVerification()` / `otpAfter()` run out of time. */
export class VerificationTimeoutError extends Error {
  constructor(message, { timeoutMs, elapsedMs, attempts } = {}) {
    super(message);
    this.name = 'VerificationTimeoutError';
    this.timeoutMs = timeoutMs;
    this.elapsedMs = elapsedMs;
    this.attempts = attempts;
  }
}

function validateWaitOptions(name, options) {
  if (typeof options?.fetchMessages !== 'function') {
    throw new TypeError(`${name}: options.fetchMessages must be a function returning the current messages`);
  }
  const { timeoutMs = 30_000, pollIntervalMs = 500 } = options;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError(`${name}: options.timeoutMs must be a positive number of milliseconds`);
  }
  if (!Number.isFinite(pollIntervalMs) || pollIntervalMs < 0) {
    throw new RangeError(`${name}: options.pollIntervalMs must be a non-negative number of milliseconds`);
  }
  options.signal?.throwIfAborted();
}

/**
 * Polls `fetchMessages()` until a message sent at or after `startedAt` holds a
 * verification code or activation link, then returns it. Each message is read
 * with `extractVerification()`, newest first. Rejects with
 * `VerificationTimeoutError` once `timeoutMs` (counted from this call) passes,
 * or with `signal.reason` when `signal` aborts.
 *
 * @param {{
 *   fetchMessages: (context: { signal: AbortSignal, startedAt: number }) => unknown,
 *   origin?: string, siteId?: string, signal?: AbortSignal,
 *   timeoutMs?: number, pollIntervalMs?: number,
 *   startedAt?: number, startToleranceMs?: number
 * }} options
 */
export async function waitForVerification(options) {
  validateWaitOptions('waitForVerification', options);
  const {
    fetchMessages,
    origin,
    siteId,
    signal,
    timeoutMs = 30_000,
    pollIntervalMs = 500,
    startedAt = Date.now(),
    startToleranceMs = 1_000
  } = options;

  const pollStart = Date.now();
  const controller = new AbortController();
  const polling = controller.signal;
  let attempts = 0;
  let lastTotal = 0;
  let lastNew = 0;

  const onAbort = () => controller.abort(signal.reason);
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => {
    const target = origin ?? siteId;
    controller.abort(new VerificationTimeoutError(
      `Timed out after ${timeoutMs} ms waiting for a verification code or link${target ? ` for ${target}` : ''} ` +
      `(${attempts} ${attempts === 1 ? 'poll' : 'polls'}; last poll returned ${lastTotal} ` +
      `${lastTotal === 1 ? 'message' : 'messages'}, ${lastNew} new)`,
      { timeoutMs, elapsedMs: Date.now() - pollStart, attempts }
    ));
  }, timeoutMs);

  // Settles with `promise`, or rejects as soon as polling is aborted or times out.
  const untilAborted = promise => new Promise((resolve, reject) => {
    if (polling.aborted) return reject(polling.reason);
    const stop = () => reject(polling.reason);
    polling.addEventListener('abort', stop, { once: true });
    promise.then(resolve, reject).finally(() => polling.removeEventListener('abort', stop));
  });
  const sleep = ms => new Promise((resolve, reject) => {
    if (polling.aborted) return reject(polling.reason);
    const stop = () => {
      clearTimeout(id);
      reject(polling.reason);
    };
    const id = setTimeout(() => {
      polling.removeEventListener('abort', stop);
      resolve();
    }, ms);
    polling.addEventListener('abort', stop, { once: true });
  });

  try {
    for (;;) {
      attempts += 1;
      const messages = await untilAborted(
        Promise.resolve().then(() => fetchMessages({ signal: polling, startedAt }))
      );
      const all = [...(messages ?? [])];
      const fresh = all
        .filter(message => message && Number.isFinite(message.timestamp) && message.timestamp >= startedAt - startToleranceMs)
        .sort((a, b) => b.timestamp - a.timestamp);
      lastTotal = all.length;
      lastNew = fresh.length;
      const now = Date.now();
      for (const message of fresh) {
        const verification = extractVerification(message, { origin, siteId, now });
        if (verification.code || verification.link) {
          return { ...verification, message, startedAt, elapsedMs: Date.now() - startedAt };
        }
      }
      await sleep(pollIntervalMs);
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * E2E helper: records `startedAt = Date.now()`, runs `action()` (for example the
 * click that sends the email), then waits for a verification code or link that
 * arrived after `startedAt`. Accepts the same options as `waitForVerification()`.
 *
 * @param {() => unknown} action
 * @param {Parameters<typeof waitForVerification>[0]} options
 */
export async function otpAfter(action, options) {
  if (typeof action !== 'function') throw new TypeError('otpAfter: action must be a function');
  validateWaitOptions('otpAfter', options);
  const startedAt = Date.now();
  await action();
  return waitForVerification({ ...options, startedAt });
}
