export declare const CODE_MAX_AGE_SECONDS: number;
export declare const SEARCH_WINDOW_SECONDS: number;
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
  now?: number;
}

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
export interface OtpAuthMigrationPayload {
  entries: TotpEntry[];
  version: number | null;
  batchSize: number | null;
  batchIndex: number | null;
  batchId: number | null;
}

export interface OtpAuthMigrationBatchOptions {
  batchSize?: number;
  batch_size?: number;
  batchIndex?: number;
  batch_index?: number;
  batchId?: number;
  batch_id?: number;
  version?: number;
  maxEntriesPerBatch?: number;
  entriesPerBatch?: number;
  maxUriLength?: number;
  maxLength?: number;
}

export interface OtpAuthMigrationBatch {
  uri: string;
  batchIndex: number;
  batchSize: number;
  batchId: number;
  count: number;
  entries: TotpEntry[];
}

export declare const OTPAUTH_MIGRATION_MAX_QR_URI_LENGTH: number;
export declare function parseOtpAuthMigrationUri(rawUri: string, fallback?: Record<string, unknown>): TotpEntry[];
export declare function parseOtpAuthMigrationPayload(rawUri: string, fallback?: Record<string, unknown>): OtpAuthMigrationPayload;
export declare function buildOtpAuthMigrationUri(entries: TotpEntry | TotpEntry[], options?: OtpAuthMigrationBatchOptions): string;
export declare function encodeOtpAuthMigrationUri(entries: TotpEntry | TotpEntry[], options?: OtpAuthMigrationBatchOptions): string;
export declare function buildOtpAuthMigrationBatchUris(entries: TotpEntry[], options?: OtpAuthMigrationBatchOptions): OtpAuthMigrationBatch[];
export declare function buildOtpAuthMigrationUris(entries: TotpEntry[], options?: OtpAuthMigrationBatchOptions): OtpAuthMigrationBatch[];
export declare function encodeOtpAuthMigrationBatchUris(entries: TotpEntry[], options?: OtpAuthMigrationBatchOptions): OtpAuthMigrationBatch[];
export interface QrMatrix {
  version: number;
  size: number;
  modules: boolean[][];
}
export declare function encodeQrMatrix(text: string): QrMatrix;
export declare function renderQrSvgString(text: string, options?: { margin?: number; darkColor?: string; lightColor?: string }): string;
export declare function createQrSvgElement(doc: Document, text: string, options?: { margin?: number; darkColor?: string; lightColor?: string; className?: string }): SVGElement;
export declare function extractTotpFromScannedText(rawText: string, fallback?: Record<string, unknown>): TotpEntry | TotpEntry[] | null;
export declare function parseTotpInput(rawInput: string, fallback?: Record<string, unknown>): TotpEntry;
export declare function generateTotpCode(entryOrSecret: string | TotpEntry, now?: number): Promise<TotpCodeResult>;
export declare function matchAllTotpHintsForSite(hints: Array<Record<string, unknown>>, origin: string, siteContext?: Record<string, unknown>): Array<Record<string, unknown>>;
export declare function matchTotpHintForSite(hints: Array<Record<string, unknown>>, origin: string, siteContext?: Record<string, unknown>): Record<string, unknown> | null;
export declare function buildOtpAuthUri(entry: TotpEntry): string;

export declare function extractVerification(
  input: string | EmailMessage,
  options?: { origin?: string; siteId?: string; now?: number }
): VerificationResult;

export interface ImapProviderPreset {
  host: string;
  port: number;
}

export interface ImapServer {
  host: string;
  port: number;
}

export interface ImapServerOptions {
  provider?: string;
  host?: string;
  port?: number;
}

export declare const IMAP_PROVIDERS: Readonly<Record<string, ImapProviderPreset>>;

export declare function resolveImapServer(
  providerOrOptions?: string | ImapServerOptions,
  overrides?: ImapServerOptions
): ImapServer;

export interface ImapSearchCriteria {
  all?: boolean;
  unseen?: boolean;
  seen?: boolean;
  recent?: boolean;
  new?: boolean;
  since?: Date | string | number;
  before?: Date | string | number;
  from?: string;
  subject?: string;
  text?: string;
}

export declare function buildSearchCriteria(criteria?: string | ImapSearchCriteria): string;

export interface ImapClientOptions {
  host: string;
  port?: number;
  secure?: boolean;
  tlsOptions?: Record<string, unknown>;
  timeout?: number;
}

export interface ImapFetchOptions {
  headers?: boolean;
  body?: boolean;
  peek?: boolean;
}

export interface ImapFetchResult {
  id: number;
  uid?: number;
  headerText?: string;
  text?: string;
  raw?: string;
}

export interface ImapSelectResult {
  exists: number;
  unseen: number | null;
  uidValidity: number | null;
}

export declare class ImapError extends Error {
  status: string;
  response: string;
}

export declare class ImapClient {
  constructor(options: ImapClientOptions);
  connect(): Promise<ImapClient>;
  login(user: string, password: string): Promise<void>;
  select(mailbox?: string): Promise<ImapSelectResult>;
  search(criteria?: string | ImapSearchCriteria): Promise<number[]>;
  fetch(ids: number | number[] | string, options?: ImapFetchOptions): Promise<ImapFetchResult[]>;
  logout(): Promise<void>;
  close(): void;
}

export interface ParsedMimeMessage {
  headers: Record<string, string>;
  from: string;
  to: string;
  subject: string;
  date: string;
  messageId: string;
  text: string;
  html: string;
  attachments: Array<{ contentType: string; filename: string | null; size: number }>;
}

export declare function parseHeaders(rawHeaders: string): Record<string, string>;
export declare function decodeMimeHeader(value: string): string;
export declare function parseRfc822Message(raw: string | Uint8Array): ParsedMimeMessage;

export interface MailboxMessage {
  id: number;
  uid?: number;
  from: string;
  subject: string;
  date: string;
  text: string;
  html: string;
  headers: Record<string, string>;
  attachments: Array<{ contentType: string; filename: string | null; size: number }>;
  raw: string;
}

export interface ReadImapMailboxOptions extends ImapServerOptions {
  email: string;
  password: string;
  secure?: boolean;
  tlsOptions?: Record<string, unknown>;
  timeout?: number;
  mailbox?: string;
  search?: string | ImapSearchCriteria;
  limit?: number;
  markSeen?: boolean;
}

export interface ReadImapMailboxResult {
  server: ImapServer;
  mailbox: string;
  exists: number;
  messages: MailboxMessage[];
}

export declare function readImapMailbox(options: ReadImapMailboxOptions): Promise<ReadImapMailboxResult>;

export interface FetchImapVerificationOptions extends ReadImapMailboxOptions {
  origin?: string;
  siteId?: string;
  now?: number;
}

export interface ImapVerificationResult extends VerificationResult {
  message: MailboxMessage | null;
  server: ImapServer;
}

export declare function fetchImapVerification(options: FetchImapVerificationOptions): Promise<ImapVerificationResult>;
