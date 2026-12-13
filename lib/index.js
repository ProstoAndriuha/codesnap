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
  extractCodeCandidates,
  extractActionLinks,
  siteIdentity,
  rankCandidates,
  unwrapLink
} from '../src/core.js';
import { readImapMailbox } from './imap.js';

/**
 * Convenience helper for QA / Playwright / E2E pipelines:
 * extracts the best verification code and/or activation link from a single email.
 * Alongside the top `code` / `link` picks, the result carries the full ranked
 * `codes` (CodeCandidate[], descending by score) and `links` (ActionLink[],
 * descending by score, unwrapped via unwrapLink()) candidate arrays.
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

  // Ranked code candidates: deduplicated by code (keeping the highest
  // score) and sorted descending by score, mirroring extractCodes ordering.
  const candidatesByCode = new Map();
  for (const candidate of extractCodeCandidates(combinedText)) {
    const previous = candidatesByCode.get(candidate.code);
    if (!previous || candidate.score > previous.score) {
      candidatesByCode.set(candidate.code, candidate);
    }
  }
  const candidates = [...candidatesByCode.values()].sort((a, b) => b.score - a.score);
  const codes = candidates.map(candidate => ({ ...candidate }));

  const identity = options.origin ? siteIdentity(options.origin) : { hostname: '', siteDomain: '', names: [] };

  // Ranked action links: unwrapped via unwrapLink() (unsafe or malformed
  // redirect targets are dropped), deduplicated by the unwrapped URL
  // (keeping the highest score), and sorted descending by score.
  const linksByUrl = new Map();
  for (const item of extractActionLinks(message, identity)) {
    const url = unwrapLink(item.url);
    if (!url) continue;
    const unwrapped = { ...item, url, host: new URL(url).hostname.toLowerCase() };
    const previous = linksByUrl.get(url);
    if (!previous || (unwrapped.score ?? 0) > (previous.score ?? 0)) {
      linksByUrl.set(url, unwrapped);
    }
  }
  const links = [...linksByUrl.values()].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

  let ranked = null;
  if (options.origin || options.siteId) {
    ranked = rankCandidates([message], {
      siteId: options.siteId ?? 'generic',
      origin: options.origin ?? '',
      now
    });
  }

  let link = null;
  const rankedLink = ranked?.candidate?.link ?? null;
  if (rankedLink) {
    const url = unwrapLink(rankedLink.url);
    if (url) {
      link = { ...rankedLink, url, host: new URL(url).hostname.toLowerCase() };
      ranked.candidate.link = link;
    }
  }
  link ??= links[0] ?? null;

  return {
    code: ranked?.candidate?.code ?? candidates[0]?.code ?? null,
    codes,
    candidates,
    link,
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
