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
  USED_CODES_MAX,
  USED_CODE_TTL_SECONDS,
  usedCodeKey,
  normalizeUsedCodes,
  pruneUsedCodes,
  isCodeUsed,
  markCodeUsed,
  markCandidateUsed,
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

import {
  extractCodes,
  extractCodeCandidates,
  extractActionLinks,
  siteIdentity,
  rankCandidates
} from '../src/core.js';

/**
 * Convenience helper for QA / Playwright / E2E pipelines:
 * extracts the best verification code and/or activation link from a single email.
 *
 * @param {string | { from?: string, subject?: string, body?: string, html?: string, timestamp?: number, id?: string }} input
 * @param {{ origin?: string, siteId?: string, now?: number, usedCodes?: Iterable<string> | Map<string, number> | Record<string, number> | null }} [options]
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
      usedCodes: options.usedCodes ?? null,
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
