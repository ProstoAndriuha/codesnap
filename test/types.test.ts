import {
  extractVerification,
  extractCodes,
  extractActionLinks,
  rankCandidates,
  checkPhishingRisk,
  parseTotpInput,
  generateTotpCode,
  IMAP_PROVIDERS,
  ImapClient,
  resolveImapServer,
  parseRfc822Message,
  readImapMailbox,
  fetchImapVerification,
} from '../lib/index.js';
import type {
  EmailMessage,
  RankResult,
  PhishingCheckResult,
  TotpEntry,
  TotpCodeResult,
  VerificationResult,
  CodeCandidate,
  ActionLink,
  ImapClientOptions,
  ImapServer,
  ImapVerificationResult,
  MailboxMessage,
  ParsedMimeMessage,
} from '../lib/index.js';

// Consumer-style smoke usage of the public TypeScript surface. This file is
// compiled with `tsc --noEmit --strict` in CI and is never executed: it pins
// lib/index.d.ts to what lib/index.js actually exports, so the declarations
// cannot silently drift from the implementation.

const message: EmailMessage = {
  from: 'GitHub <noreply@github.com>',
  subject: 'Your GitHub verification code',
  body: 'Enter this verification code to sign in: 482913.',
  timestamp: Date.now(),
};

const verification: VerificationResult = extractVerification(message, {
  origin: 'https://github.com',
  siteId: 'github',
  now: Date.now(),
});
const code: string | null = verification.code;
const verificationCodes: CodeCandidate[] = verification.codes;
const verificationCandidates: CodeCandidate[] = verification.candidates;
const verificationLink: ActionLink | null = verification.link;
const verificationLinks: ActionLink[] = verification.links;
const topCodeValue: string | undefined = verification.codes[0]?.code;
const topCodeScore: number | undefined = verification.codes[0]?.score;
const topLinkUrl: string | undefined = verification.links[0]?.url;
const topLinkScore: number | undefined = verification.links[0]?.score;

const codes: string[] = extractCodes('Your code is 739104');
const links: ActionLink[] = extractActionLinks(message);

const ranked: RankResult = rankCandidates([message], {
  siteId: 'github',
  sender: 'noreply@github.com',
  learnedSenders: ['noreply@github.com'],
  origin: 'https://github.com',
  now: Date.now(),
});
const status: 'found' | 'choose' | 'none' = ranked.status;

const risk: PhishingCheckResult = checkPhishingRisk(
  'https://github.com',
  ['github.com'],
  ['https://github.com'],
);
const suspicious: boolean = risk.suspicious;

const totpEntry: TotpEntry = parseTotpInput(
  'otpauth://totp/GitHub:user?secret=JBSWY3DPEHPK3PXP&issuer=GitHub',
);
const secret: string = totpEntry.secret;

async function makeCode(): Promise<TotpCodeResult> {
  return generateTotpCode(totpEntry, Date.now());
}

export {
  code,
  verificationCodes,
  verificationCandidates,
  verificationLink,
  verificationLinks,
  topCodeValue,
  topCodeScore,
  topLinkUrl,
  topLinkScore,
  codes,
  links,
  ranked,
  status,
  risk,
  suspicious,
  secret,
  makeCode
};

const imapServer: ImapServer = resolveImapServer('gmail');
const gmailHost: string = IMAP_PROVIDERS.gmail.host;
const imapOptions: ImapClientOptions = { host: imapServer.host, port: imapServer.port };
const imapClient: ImapClient = new ImapClient(imapOptions);
const parsedMime: ParsedMimeMessage = parseRfc822Message('From: a@b.c\r\nSubject: hi\r\n\r\ncode 123456');

async function readMailbox(): Promise<MailboxMessage[]> {
  const mailbox = await readImapMailbox({ email: 'dev@example.com', password: 'app-password', provider: 'gmail' });
  return mailbox.messages;
}

async function readImapCode(): Promise<ImapVerificationResult> {
  return fetchImapVerification({ email: 'dev@example.com', password: 'app-password', host: 'imap.example.com', origin: 'https://github.com' });
}

export { imapServer, gmailHost, imapClient, parsedMime, readMailbox, readImapCode };
