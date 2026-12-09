# CodeSnap — email verification codes, activation links & local 2FA

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Good First Issues](https://img.shields.io/github/issues/ProstoAndriuha/codesnap/good%20first%20issue?label=good%20first%20issues&color=7057ff)](https://github.com/ProstoAndriuha/codesnap/labels/good%20first%20issue)
[![Firefox Add-ons](https://img.shields.io/github/issues/ProstoAndriuha/codesnap/firefox?label=firefox%20mv3&color=ff7139)](https://github.com/ProstoAndriuha/codesnap/labels/firefox)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

Manifest V3 browser extension (**Chrome, Edge, Brave & Firefox preview**) and zero-dependency Node.js library/CLI (**`codesnap-otp`**): find recent email verification codes and confirmation/activation links across 12+ mail providers — plus built-in encrypted 2FA TOTP & 1-click Dual Fill — **100% locally**. Never submits website forms or opens links without your click.

Version 1.4.1. Zero backend servers, zero Python, zero helper ZIPs, zero stored mail passwords.

- **Free & Pro (`Ed25519` offline license keys `CS1-...`)**: 12 webmail providers (including **Gmail Web**) + up to 5 local 2FA keys + Multi-Cell Paste + Phishing Guard work free offline; **CodeSnap Pro** unlocks Direct Google / Gmail OAuth API, unlimited 2FA (>5) + bulk vault import, 1-click Dual Fill, and Withdraw Check (`$0` server cost — verified purely via `crypto.subtle.verify`).
- **Gmail**: direct Google OAuth + Gmail API (multiple accounts, Pro), or open Gmail Web tab (Free).
- **Yandex, Outlook / Hotmail, Yahoo, Mail.ru, Proton Mail, iCloud, Zoho, Rambler, Fastmail, AOL, GMX**: read recent verification codes and activation links locally from open webmail tabs and receive updates while the tab is open — without sharing passwords or using any external server.
- **Built-in Local Authenticator (TOTP), Offline QR Transfer, Clock Skew Sync & Bulk Import/Export**: full Authenticator view & standalone window with live 30-second pie timers, offline `jsQR` scanner & QR Region Sniper (`🎯`), PC clock skew check/offset (`⏱`), offline `<svg>` QR export to phone (`📱`), and 1-click import/export (Authenticator `.txt`/`.json`, `.2fas`, Aegis, Bitwarden, `otpauth-migration://`, CSV, QR PNG/SVG).
- **Multi-Account Matching, Dual Fill, Phishing Guard, Smart Paste & Withdrawal Check**: automatically picks the matching 2FA account, splits clipboard codes across 4–8 box OTP forms (`📋 Разложить по ячейкам`), includes opt-in **Withdrawal details check** (`Settings → Withdrawal details check`), manual field picker (`📍`), Smart Grace Wait (`≤ 3s`), and local clone/homograph Phishing Guard.
- **Quick Hotkey, Context Menu, Mute & Smart Learning**: `Alt+Shift+V` shortcut & right-click menu, 45-second clipboard auto-clear, per-site chip muting, and automatic per-site mailbox learning (`learnedAccounts`).
- **Optional direct local APIs**: Fastmail JMAP API token (`https://api.fastmail.com/*`) and Outlook Microsoft Graph PKCE (`https://graph.microsoft.com/*`) directly from your browser.

[Website](https://codesnap.fundingbotsecret.pp.ua/) · [Privacy](https://codesnap.fundingbotsecret.pp.ua/privacy.html) · [Support](https://codesnap.fundingbotsecret.pp.ua/support.html) · [Changelog](CHANGELOG.md) · [Releases](https://github.com/ProstoAndriuha/codesnap/releases)

---

## Use as a Node.js Library & CLI (`codesnap-otp`)

Reuse CodeSnap's contextual email OTP / activation-link parser, Phishing Guard, and RFC 6238 TOTP / `otpauth-migration://` engine directly in **Playwright / Cypress E2E tests**, QA pipelines, or Node.js tools (ESM, TypeScript types included, zero runtime dependencies):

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

**CLI reference** (`npx codesnap-otp`):

| Subcommand | Purpose | Flags |
|---|---|---|
| `extract` | Pull verification codes / activation links out of an email (text from stdin) | `--file <path>` read a file instead of stdin, `--origin <url>`, `--from <email>`, `--subject <text>`, `--json` |
| `totp <otpauth-uri-or-base32>` | Generate the current RFC 6238 TOTP code | `--json` |
| `phishing <origin-or-url>` | Check an origin/URL for phishing risk; exits non-zero when suspicious | `--json` |
| `--version`, `--help` | Print the version / usage | — |

```bash
echo "Your login code is 482913" | npx codesnap-otp extract
npx codesnap-otp extract --file email.eml --origin https://github.com --json
npx codesnap-otp totp "otpauth://totp/GitHub:dev@example.com?secret=JBSWY3DPEHPK3PXP"
npx codesnap-otp phishing https://github.com --json
```

TypeScript users get the same API with bundled types (`lib/index.d.ts`):

```ts
import {
  extractVerification,
  generateTotpCode,
  parseTotpInput,
  checkPhishingRisk,
  unwrapLink
} from 'codesnap-otp';
import type { EmailMessage, VerificationResult, TotpCodeResult, PhishingCheckResult } from 'codesnap-otp';

const input: EmailMessage = {
  from: 'GitHub <noreply@github.com>',
  subject: 'Your GitHub verification code',
  body: 'Enter this verification code to sign in: 482913. Order #998877.'
};
const result: VerificationResult = extractVerification(input, { origin: 'https://github.com' });
const totp: TotpCodeResult = await generateTotpCode(parseTotpInput('otpauth://totp/...'));
const risk: PhishingCheckResult = checkPhishingRisk('https://github.com');
const link: string | null = unwrapLink('https://www.google.com/url?q=https%3A%2F%2Fgithub.com');
```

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
| CSV | ✅ | — |
| QR code (PNG / SVG) | ✅ (scan) | ✅ (SVG) |

## Install / Update (Browser Extension)

- **Chrome / Edge / Brave (Chromium 137+):** extract `CodeSnap-Chrome.zip` into a stable folder and load unpacked in `chrome://extensions` with Developer mode enabled. Updates replace files in that same folder; click Reload.
- **Firefox (MV3 preview):** run `npm run build:firefox`, then open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → select `dist-firefox/manifest.json`. See open [`firefox`](https://github.com/ProstoAndriuha/codesnap/labels/firefox) issues for ongoing AMO release work.

## Shortcuts & Local Features

1. **`Alt+Shift+V` (or Right-click -> CodeSnap)**: find and fill the latest email code or matching 2FA TOTP code on demand (including active inputs or clipboard fallback).
2. **2FA / TOTP Vault**: open the popup, click **+ Add 2FA key** (scan QR/`otpauth://` from the current page or paste Base32), optionally protect with a PIN. Inline 2FA chips appear ONLY on websites that match a saved 2FA entry.
3. **Dual Fill**: when a security screen asks for both Email OTP and 2FA Authenticator, CodeSnap shows a combined fill option (`Email + 2FA`).

## Development

Node.js 20+: `npm ci`, `npm run lint`, `npm test`, `npm run build`, `npm run browser-smoke`, `npm run build:firefox`. `npm run release:chrome` builds `dist/`, updates `CodeSnap-Chrome`, and writes `CodeSnap-Chrome.zip`.

## Contributing

Contributions are welcome — especially **Firefox Add-ons (AMO) compatibility**, **`codesnap-otp` library / Playwright & Cypress recipes**, **UI translations (`_locales/`)**, **site ecosystem presets (`src/core.js`)**, **webmail tab selectors (`src/webmail.js`)**, and **OTP/HTML test fixtures (`test/`)**!

- Read [CONTRIBUTING.md](CONTRIBUTING.md) for the 5-step setup and fair-play guidelines.
- First-time contributors: browse [`good first issue`](https://github.com/ProstoAndriuha/codesnap/labels/good%20first%20issue) tasks.
- Returning contributors: browse [`help wanted`](https://github.com/ProstoAndriuha/codesnap/labels/help%20wanted) and [`firefox`](https://github.com/ProstoAndriuha/codesnap/labels/firefox) issues.

## Contributors

<a href="https://github.com/ProstoAndriuha/codesnap/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=ProstoAndriuha/codesnap" alt="Contributors" />
</a>