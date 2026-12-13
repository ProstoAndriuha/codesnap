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
  parseOtpAuthMigrationPayload,
  buildOtpAuthMigrationUri,
  encodeOtpAuthMigrationUri,
  buildOtpAuthMigrationBatchUris,
  buildOtpAuthMigrationUris,
  encodeOtpAuthMigrationBatchUris,
  OTPAUTH_MIGRATION_MAX_QR_URI_LENGTH,
  extractTotpFromScannedText,
  parseTotpInput,
  generateTotpCode,
  matchAllTotpHintsForSite,
  matchTotpHintForSite,
  buildOtpAuthUri
} from '../src/totp.js';

export {
  encodeQrMatrix,
  renderQrSvgString,
  createQrSvgElement
} from '../src/qr-generator.js';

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
