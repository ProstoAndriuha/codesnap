export declare const CODE_MAX_AGE_SECONDS: number;
export declare const SEARCH_WINDOW_SECONDS: number;
export declare const USED_CODES_MAX: number;
export declare const USED_CODE_TTL_SECONDS: number;
export declare const TOTP_GRACE_SECONDS: number;

export interface EcosystemPreset {
  siteDomains: string[];
  mailDomains: string[];
  aliases: string[];
}

export declare const SITES: Readonly<Record<string, { name: string; origins: string[]; subject: RegExp }>>;
export declare const ECOSYSTEMS: readonly EcosystemPreset[];

export interface SiteIdentity {
  hostname: string;
  hostName: string;
  siteDomain: string;
  names: string[];
}

export interface EmailMessage {
  id?: string;
  from?: string;
  replyTo?: string;
  subject?: string;
  body?: string;
  html?: string;
  authResults?: string;
  timestamp?: number;
  accountEmail?: string;
}

export interface CodeCandidate {
  code: string;
  score: number;
  kind?: string;
  used?: boolean;
}

export interface ActionLink {
  url: string;
  label?: string;
  score?: number;
}

export interface RankOptions {
  siteId?: string;
  sender?: string | null;
  learnedSenders?: string[];
  preferredAccount?: string | null;
  origin?: string;
  siteContext?: Record<string, unknown>;
  startedAt?: number | null;
  startToleranceMs?: number;
  usedCodes?: UsedCodesInput | null;
  now?: number;
}

export type UsedCodesInput =
  | Iterable<string | { key?: string; messageId?: string; id?: string; code?: string; url?: string; expiresAt?: number }>
  | Map<string, number>
  | Record<string, number>;

export interface RankResult {
  status: 'found' | 'choose' | 'none';
  candidate?: {
    code?: string;
    link?: ActionLink;
    from?: string;
    subject?: string;
    timestamp?: number;
    [key: string]: unknown;
  };
  candidates?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface PhishingCheckResult {
  suspicious: boolean;
  reason?: string;
  similarTo?: string;
  hostname?: string;
}

export interface TotpEntry {
  secret: string;
  issuer?: string;
  account?: string;
  digits?: number;
  period?: number;
  algorithm?: 'SHA1' | 'SHA256' | 'SHA512' | string;
}

export interface TotpCodeResult {
  code: string;
  remainingSeconds: number;
  period: number;
  digits: number;
  counter: number;
}

export interface VerificationResult {
  code: string | null;
  codes: string[];
  candidates: CodeCandidate[];
  link: ActionLink | null;
  links: ActionLink[];
  ranked: RankResult | null;
}

export declare function siteForOrigin(origin: string): string | null;
export declare function trustedOrigin(origin: string, siteId: string): boolean;
export declare function normalizeSender(value: string): string;
export declare function senderMatches(header: string, trustedAddress: string): boolean;
export declare function rootDomainOf(hostname: string): string;
export declare function dkimDomains(authResults: string): string[];
export declare function matchesMaskedEmail(accountEmail: string, maskedEmail: string): boolean;
export declare function subjectMatches(subject: string, siteId: string): boolean;
export declare function lifetimeSeconds(body: string): number;
export declare function candidateIsFresh(candidate: { timestamp?: number; created?: number; lifetimeSeconds?: number }, now?: number): boolean;
export declare function isFresh(timestamp: number, now?: number, maxAgeSeconds?: number): boolean;
export declare function usedCodeKey(messageId?: string | null, code?: string | null): string | null;
export declare function normalizeUsedCodes(usedCodes?: UsedCodesInput | null, now?: number): Map<string, number>;
export declare function pruneUsedCodes(usedCodes?: UsedCodesInput | null, now?: number): Map<string, number>;
export declare function isCodeUsed(usedCodes: UsedCodesInput | null | undefined, messageId?: string | null, code?: string | null, now?: number): boolean;
export declare function markCodeUsed(usedCodes: UsedCodesInput | null | undefined, messageId?: string | null, code?: string | null, options?: { now?: number; ttlSeconds?: number; lifetimeSeconds?: number; expiresAt?: number }): Map<string, number>;
export declare function markCandidateUsed(usedCodes: UsedCodesInput | null | undefined, candidate?: { id?: string; messageId?: string; code?: string | null; link?: ActionLink | null; from?: string; timestamp?: number; lifetimeSeconds?: number } | null, options?: { now?: number; ttlSeconds?: number; lifetimeSeconds?: number; expiresAt?: number }): Map<string, number>;
export declare function extractCodeCandidates(text: string, options?: Record<string, unknown>): CodeCandidate[];
export declare function extractCodes(text: string, options?: Record<string, unknown>): string[];
export declare function extractActionLinks(message: EmailMessage, identity?: Partial<SiteIdentity>): ActionLink[];
export declare function siteIdentity(origin: string, context?: Record<string, unknown>): SiteIdentity;
export declare function extractWithdrawalInfo(subject: string, body: string): Record<string, unknown> | null;
export declare function rankCandidates(messages: EmailMessage[], options: RankOptions): RankResult;
export declare function decodePunycodeLabel(label: string): string;
export declare function confusableSkeleton(str: string): string;
export declare function levenshteinDistance(a: string, b: string): number;
export declare function checkPhishingRisk(origin: string, extraProtectedDomains?: string[], trustedOrigins?: string[]): PhishingCheckResult;
export declare function unwrapLink(rawUrl: string): string | null;

export declare function normalizeClockOffset(raw: unknown): number;
export declare function extractBrandFromAccountLabel(rawAccount: string): string;
export declare function extractAccountEmail(rawAccount: string, rawIssuer?: string): string;
export declare function normalizeBase32(raw: string): string;
export declare function decodeBase32(raw: string): Uint8Array;
export declare function encodeBase32(bytes: Uint8Array): string;
export declare function parseOtpAuthMigrationUri(rawUri: string, fallback?: Record<string, unknown>): TotpEntry[];
export declare function extractTotpFromScannedText(rawText: string, fallback?: Record<string, unknown>): TotpEntry | TotpEntry[] | null;
export declare function parseTotpInput(rawInput: string, fallback?: Record<string, unknown>): TotpEntry;
export declare function generateTotpCode(entryOrSecret: string | TotpEntry, now?: number): Promise<TotpCodeResult>;
export declare function matchAllTotpHintsForSite(hints: Array<Record<string, unknown>>, origin: string, siteContext?: Record<string, unknown>): Array<Record<string, unknown>>;
export declare function matchTotpHintForSite(hints: Array<Record<string, unknown>>, origin: string, siteContext?: Record<string, unknown>): Record<string, unknown> | null;
export declare function buildOtpAuthUri(entry: TotpEntry): string;

export declare function extractVerification(
  input: string | EmailMessage,
  options?: { origin?: string; siteId?: string; now?: number; usedCodes?: UsedCodesInput | null }
): VerificationResult;
