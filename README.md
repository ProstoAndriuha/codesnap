<div align="center">

<img src="docs/assets/icon-128.png" alt="CodeSnap" width="76" height="76">

# CodeSnap

**Email verification codes, activation links & local 2FA — right beside the field.**
**100% local in your browser. Zero servers. Zero AI. Zero stored mail passwords.**

[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/akglkflefbkdmfebpkicebgkapmgmnob?label=Chrome%20Web%20Store&color=4285f4)](https://chromewebstore.google.com/detail/codesnap-%E2%80%93-email-codes-ac/akglkflefbkdmfebpkicebgkapmgmnob)
[![Chrome Users](https://img.shields.io/chrome-web-store/users/akglkflefbkdmfebpkicebgkapmgmnob?label=users&color=34a853)](https://chromewebstore.google.com/detail/codesnap-%E2%80%93-email-codes-ac/akglkflefbkdmfebpkicebgkapmgmnob)
[![Chrome Rating](https://img.shields.io/chrome-web-store/rating/akglkflefbkdmfebpkicebgkapmgmnob?label=rating&color=fbbc05)](https://chromewebstore.google.com/detail/codesnap-%E2%80%93-email-codes-ac/akglkflefbkdmfebpkicebgkapmgmnob/reviews)
[![Firefox MV3 + Android](https://img.shields.io/badge/Firefox-Desktop%20140%2B%20%7C%20Android%20142%2B-ff7139)](https://github.com/ProstoAndriuha/codesnap/releases/latest)
[![Zero Servers](https://img.shields.io/badge/backend-zero%20servers-187453)](#)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Good First Issues](https://img.shields.io/github/issues/ProstoAndriuha/codesnap/good%20first%20issue?label=good%20first%20issues&color=7057ff)](https://github.com/ProstoAndriuha/codesnap/labels/good%20first%20issue)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

**[Install on Chrome Web Store](https://chromewebstore.google.com/detail/codesnap-%E2%80%93-email-codes-ac/akglkflefbkdmfebpkicebgkapmgmnob)** ·
**[Download for Firefox (Desktop & Android)](https://github.com/ProstoAndriuha/codesnap/releases/latest)** ·
[Website](https://codesnap.fundingbotsecret.pp.ua/) ·
[Privacy](https://codesnap.fundingbotsecret.pp.ua/privacy.html) ·
[Changelog](CHANGELOG.md) ·
[Releases](https://github.com/ProstoAndriuha/codesnap/releases)

<br>

<img src="docs/assets/codesnap-demo-1.4.1.png" alt="CodeSnap showing an email verification code and one-click fill button beside an OTP input" width="820">

</div>

Manifest V3 browser extension (**Chrome, Edge, Brave, Firefox Desktop 140+ & Firefox for Android 142+**) and zero-dependency Node.js library/CLI (**`codesnap-otp`**): find recent email verification codes and confirmation/activation links across 12+ mail providers — plus built-in encrypted 2FA TOTP & 1-click Dual Fill — **100% locally**. Never submits website forms or opens links without your click.

Version 1.6.0. Zero backend servers, zero AI/LLM uploads, zero Python, zero helper ZIPs, zero stored mail passwords.

- **Free & Pro (`Ed25519` offline license keys `CS1-...`)**: 12+ webmail providers (including **Gmail Web**) + up to 5 local 2FA keys + Multi-Cell Paste + Phishing Guard work free offline; **CodeSnap Pro** unlocks Direct Google / Gmail OAuth API, unlimited 2FA (>5) + bulk vault import, 1-click Dual Fill, and Withdraw Check (`$0` server cost — verified purely via `crypto.subtle.verify`).
- **6 UI Languages with In-Popup Switcher**: English (`en`), Spanish (`es`), Japanese (`ja`), Korean (`ko`), Russian (`ru`), and Ukrainian (`uk`) — switch right inside the popup regardless of browser locale.
- **Gmail**: direct Google OAuth + Gmail API (multiple accounts, Pro), or open Gmail Web tab (Free).
- **Yandex, Outlook / Hotmail, Yahoo, Mail.ru, Proton Mail, iCloud, Zoho, Rambler, Fastmail, AOL, GMX**: read recent verification codes and activation links locally from open webmail tabs and receive updates while the tab is open — without sharing passwords or using any external server.
- **Built-in Local Authenticator (TOTP), Offline QR Transfer, Clock Skew Sync & Bulk Import/Export**: full Authenticator view & standalone window with live 30-second pie timers, offline `jsQR` scanner & QR Region Sniper (`🎯`), PC clock skew check/offset (`⏱`), offline `<svg>` QR export to phone (`📱`), and 1-click import/export (Authenticator `.txt`/`.json`, `.2fas`, Aegis, andOTP, Stratum, Proton Authenticator, Bitwarden, Ente Auth, KeePassXC, `otpauth-migration://`, CSV, QR PNG/SVG).
- **Multi-Account Matching, Dual Fill, Phishing Guard, Smart Paste & Withdrawal Check**: automatically picks the matching 2FA account, splits clipboard codes across 4–8 box OTP forms (`📋 Разложить по ячейкам`), includes opt-in **Withdrawal details check** (`Settings → Withdrawal details check`), manual field picker (`📍`), Smart Grace Wait (`≤ 3s`), and local clone/homograph Phishing Guard.
- **Quick Hotkey, Context Menu, Mute & Smart Learning**: `Alt+Shift+V` shortcut & right-click menu, 45-second clipboard auto-clear, per-site chip muting, and automatic per-site mailbox learning (`learnedAccounts`).
- **Optional direct local APIs**: Fastmail JMAP API token (`https://api.fastmail.com/*`) and Outlook Microsoft Graph PKCE (`https://graph.microsoft.com/*`) directly from your browser.
- **No AI / No LLM Processing**: all email parsing, link unwrapping, and phishing detection run deterministically inside your browser or Node.js process with read-only access and zero external model uploads.

[Website](https://codesnap.fundingbotsecret.pp.ua/) · [Privacy](https://codesnap.fundingbotsecret.pp.ua/privacy.html) · [Support](https://codesnap.fundingbotsecret.pp.ua/support.html) · [Changelog](CHANGELOG.md) · [Releases](https://github.com/ProstoAndriuha/codesnap/releases)

---

## Use as a Node.js Library & CLI (`codesnap-otp`)

Reuse CodeSnap's contextual email OTP / activation-link parser, Phishing Guard, zero-dependency `node:tls` IMAP reader, and RFC 6238 TOTP / `otpauth-migration://` engine directly in **Playwright / Cypress E2E tests**, QA pipelines, or Node.js tools (ESM, TypeScript types included, zero runtime dependencies):

```js
import { extractVerification, generateTotpCode, parseTotpInput, checkPhishingRisk } from 'codesnap-otp';

const { code, link } = extractVerification(
  {
    from: 'GitHub <noreply@github.com>',
    subject: 'Your GitHub verification code',
    body: 'Enter this verification code to sign in: 482913. Order #998877.'
  },
  { origin: 'https://github.com' }
);
// => code: "482913" (ignores order numbers, prices, and trap links)

const totp = await generateTotpCode(parseTotpInput('otpauth://totp/GitHub:dev@example.com?secret=JBSWY3DPEHPK3PXP'));
const phishing = checkPhishingRisk('https://github.com');
```

**CLI:**
```bash
echo "Your login code is 482913" | npx codesnap-otp extract
npx codesnap-otp totp "otpauth://totp/GitHub:dev@example.com?secret=JBSWY3DPEHPK3PXP"
npx codesnap-otp phishing https://github.com --json
npx codesnap-otp unwrap "https://www.google.com/url?q=https://github.com/session"
```

**Wait for the email in E2E tests** with `otpAfter(action, options)`: it records `startedAt = Date.now()` right before `action()`, then polls your `fetchMessages()` until a message sent after `startedAt` holds a code or link (older messages are ignored):

```js
import { otpAfter, VerificationTimeoutError } from 'codesnap-otp';

const { code, link, message, elapsedMs } = await otpAfter(
  () => page.getByRole('button', { name: 'Continue' }).click(),
  {
    // Return the inbox as EmailMessage objects ({ from, subject, body, html, timestamp });
    // forward `signal` to fetch() so a timeout or abort cancels the request.
    fetchMessages: ({ signal }) => fetchMailpitMessages('http://localhost:8025', recipient, { signal }),
    origin: 'https://app.example.com',
    timeoutMs: 30_000,   // default 30000, counted from when polling starts
    pollIntervalMs: 500, // default 500
    signal: AbortSignal.timeout(60_000) // optional: cancel from outside
  }
);
```

`waitForVerification(options)` does the same without an action (`startedAt` defaults to the call time). Both reject with `VerificationTimeoutError` (with `timeoutMs`, `elapsedMs` and `attempts`) on timeout, or with `signal.reason` when aborted. Messages without a numeric `timestamp` (ms) are skipped, and `startToleranceMs` (default 1000) allows for mail dated up to a second before `startedAt`.

See [examples/playwright-mailpit.js](examples/playwright-mailpit.js) for a ready-to-use Playwright + Mailpit E2E recipe.

---

### Supported 2FA Import / Export Formats

| Format | Import | Export |
|--------|:------:|:------:|
| Authenticator `.txt` (otpauth) | ✅ | ✅ |
| Authenticator `.json` | ✅ | ✅ |
| `.2fas` (2FAS) | ✅ | — |
| Aegis (`.json` / plain) | ✅ | — |
| Bitwarden | ✅ | — |
| Google Authenticator (`otpauth-migration://`) | ✅ | — |
| Ente Auth (plaintext `otpauth://` export, trashed codes skipped) | ✅ | — |
| KeePassXC (CSV / XML export, `TOTP` / `otp` field) | ✅ | — |
| andOTP (plain JSON) / Stratum (unencrypted JSON backup), HOTP / Steam skipped | ✅ | — |
| Proton Authenticator (JSON export, non-TOTP entries skipped) | ✅ | — |
| CSV (header with a `TOTP` column, or rows with a Base32 secret) | ✅ | — |
| QR code (PNG / SVG) | ✅ (scan) | ✅ (SVG) |

## Install / Update (Browser Extension)

- **Chrome / Edge / Brave (Chromium 137+):** install directly from the **[Chrome Web Store](https://chromewebstore.google.com/detail/codesnap-%E2%80%93-email-codes-ac/akglkflefbkdmfebpkicebgkapmgmnob)**, or download `CodeSnap-Chrome.zip` from [GitHub Releases](https://github.com/ProstoAndriuha/codesnap/releases/latest) to load unpacked in `chrome://extensions`.
- **Firefox Desktop (140+) & Firefox for Android (142+):** download `CodeSnap-FirefoxAMO.zip` from [GitHub Releases](https://github.com/ProstoAndriuha/codesnap/releases/latest) (AMO listing in review), or run `npm run build:firefox` and load `dist-firefox/manifest.json` via `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** (or `npx web-ext run -t firefox-android` for Android). See [CONTRIBUTING.md](CONTRIBUTING.md#testing-in-firefox) for Firefox OAuth redirect URI notes.

## Shortcuts & Local Features

1. **`Alt+Shift+V` (or Right-click -> CodeSnap)**: find and fill the latest email code or matching 2FA TOTP code on demand (including active inputs or clipboard fallback).
2. **2FA / TOTP Vault**: open the popup, click **+ Add 2FA key** (scan QR/`otpauth://` from the current page or paste Base32), optionally protect with a PIN. Inline 2FA chips appear ONLY on websites that match a saved 2FA entry.
3. **Dual Fill**: when a security screen asks for both Email OTP and 2FA Authenticator, CodeSnap shows a combined fill option (`Email + 2FA`).

## Development

Node.js 20+:
- `npm ci`, `npm run lint`, `npm test`, `npx tsc --noEmit`
- `npm run build` (Chrome `dist/`), `npm run build:firefox` (Firefox Desktop + Android `dist-firefox/`)
- `npm run browser-smoke` (Chromium), `npm run browser-smoke:firefox` (Firefox MV3)
- Cross-platform release packagers (Linux / macOS / Windows): `npm run release:webstore` (`CodeSnap-ChromeWebStore.zip`), `npm run release:chrome` (`CodeSnap-Chrome.zip`), `npm run release:firefox` (`CodeSnap-FirefoxAMO.zip` + `CodeSnap-FirefoxAMO-Source.zip`), or `npm run release:all` for all targets at once.

## Roadmap

Track progress and pick up tasks directly in GitHub Issues:

### Browser Extension (UX & Security)
- [ ] **Pause for 1 hour (Snooze)** ([#181](https://github.com/ProstoAndriuha/codesnap/issues/181))
- [ ] **Recent Emails plain-text fallback tab** ([#182](https://github.com/ProstoAndriuha/codesnap/issues/182))
- [ ] **Email snippet & full unwrapped URL preview before opening links** ([#183](https://github.com/ProstoAndriuha/codesnap/issues/183))
- [ ] **First-run consent welcome screen** ([#184](https://github.com/ProstoAndriuha/codesnap/issues/184))
- [ ] **System / Light / Dark theme toggle** ([#185](https://github.com/ProstoAndriuha/codesnap/issues/185))
- [ ] **Optional sound & desktop notifications + configurable polling (5–60s)** ([#186](https://github.com/ProstoAndriuha/codesnap/issues/186))
- [ ] **Strict CSP hardening (`object-src 'none'; base-uri 'none'; form-action 'none'`)** ([#188](https://github.com/ProstoAndriuha/codesnap/issues/188))
- [ ] **Optional zero-OAuth Gmail Atom feed mode** ([#189](https://github.com/ProstoAndriuha/codesnap/issues/189))
- [ ] **Explicit mailbox/account label on code cards** ([#190](https://github.com/ProstoAndriuha/codesnap/issues/190))
- [ ] **Global site allowlist / blocklist in Settings** ([#191](https://github.com/ProstoAndriuha/codesnap/issues/191))
- [ ] **Opt-in toolbar badge showing latest OTP** ([#192](https://github.com/ProstoAndriuha/codesnap/issues/192))
- [ ] **Move/encrypt `localApiAccounts` tokens out of plain `chrome.storage.local`** ([#193](https://github.com/ProstoAndriuha/codesnap/issues/193))
- [ ] **Static XSS sink check & `npm audit` in CI** ([#194](https://github.com/ProstoAndriuha/codesnap/issues/194))
- [ ] **Offline printable / PDF 2FA Backup Sheet with QR codes** ([#205](https://github.com/ProstoAndriuha/codesnap/issues/205))
- [ ] **Gentle review prompt after 5 successful fills** ([#206](https://github.com/ProstoAndriuha/codesnap/issues/206))

### Algorithms & Sync
- [ ] **Track already-used codes (`usedCodes`) on resend** ([#195](https://github.com/ProstoAndriuha/codesnap/issues/195))
- [x] **Gmail HTTP `403` `rateLimit` / `quotaExceeded` cooldown backoff** ([#196](https://github.com/ProstoAndriuha/codesnap/issues/196), [#226](https://github.com/ProstoAndriuha/codesnap/pull/226))
- [x] **Incremental sync via Gmail History API (`historyId`)** ([#197](https://github.com/ProstoAndriuha/codesnap/issues/197), [#219](https://github.com/ProstoAndriuha/codesnap/pull/219))
- [x] **Reliable fail-open Smart Polling** ([#198](https://github.com/ProstoAndriuha/codesnap/issues/198), [#220](https://github.com/ProstoAndriuha/codesnap/pull/220))

### Firefox & Mobile
- [x] **Firefox MV3 release on AMO** ([`firefox` label](https://github.com/ProstoAndriuha/codesnap/labels/firefox), [#99](https://github.com/ProstoAndriuha/codesnap/issues/99), [#120](https://github.com/ProstoAndriuha/codesnap/issues/120)–[#126](https://github.com/ProstoAndriuha/codesnap/issues/126))
- [x] **Firefox for Android (`gecko_android`) support** ([#202](https://github.com/ProstoAndriuha/codesnap/issues/202))

### `codesnap-otp` Library, CLI & Web Tools
- [x] **Zero-dependency `node:tls` IMAP mailbox reader** (merged via [#175](https://github.com/ProstoAndriuha/codesnap/pull/175))
- [x] **`otpAfter()` / `waitForVerification()` async helper** ([#199](https://github.com/ProstoAndriuha/codesnap/issues/199), [#227](https://github.com/ProstoAndriuha/codesnap/pull/227))
- [ ] **Zero-dependency Mailpit & MailHog REST adapters** ([#200](https://github.com/ProstoAndriuha/codesnap/issues/200))
- [ ] **Ranked `codes[]` & `links[]` candidate arrays** ([#201](https://github.com/ProstoAndriuha/codesnap/issues/201))
- [ ] **Reusable GitHub Action & Playwright fixture** ([#203](https://github.com/ProstoAndriuha/codesnap/issues/203))
- [ ] **Client-side OTP Parser Tester & 2FA Migration Converter page** ([#204](https://github.com/ProstoAndriuha/codesnap/issues/204))

## Contributing

Contributions are welcome — especially **Firefox Add-ons (AMO) compatibility**, **`codesnap-otp` library / Playwright & Cypress recipes**, **UI translations (`_locales/`)**, **site ecosystem presets (`src/core.js`)**, **webmail tab selectors (`src/webmail.js`)**, and **OTP/HTML test fixtures (`test/`)**!

- Read [CONTRIBUTING.md](CONTRIBUTING.md) for the 5-step setup and fair-play guidelines.
- First-time contributors: browse [`good first issue`](https://github.com/ProstoAndriuha/codesnap/labels/good%20first%20issue) tasks.
- Returning contributors: browse [`help wanted`](https://github.com/ProstoAndriuha/codesnap/labels/help%20wanted) and [`firefox`](https://github.com/ProstoAndriuha/codesnap/labels/firefox) issues.

## Webmail Tab Troubleshooting

If CodeSnap is not detecting verification codes from your webmail:

- Keep the webmail tab open in the same browser profile where CodeSnap is installed.
- After installing or updating CodeSnap, refresh the webmail tab once.
- Open CodeSnap Settings and make sure **Local webmail tab reading** is enabled.

## Contributors

<a href="https://github.com/ProstoAndriuha/codesnap/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=ProstoAndriuha/codesnap" alt="Contributors" />
</a>
