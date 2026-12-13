# Changelog

All notable changes to **CodeSnap** are documented in this file.

## [Unreleased]

### Added
- **`otpAfter()` / `waitForVerification()` async helpers (`codesnap-otp`)**: poll a caller-supplied `fetchMessages()` for a verification code or activation link that arrived after the action started, with `timeoutMs`, `pollIntervalMs`, `AbortSignal` support and a `VerificationTimeoutError` on timeout ([#199](https://github.com/ProstoAndriuha/codesnap/issues/199)).

## [1.5.0] - 2026-12-12

### Added
- **Zero-dependency Node.js library & CLI (`codesnap-otp`)**: exported contextual email OTP/activation-link extraction, Phishing Guard, and RFC 6238 TOTP / 2FA migration parsing via `lib/index.js`, TypeScript definitions (`lib/index.d.ts`), CLI (`bin/codesnap-otp.js` including `unwrap`), and Playwright + Mailpit E2E example (`examples/playwright-mailpit.js`).
- **New UI translations**: Spanish (`es`), Korean (`ko`), Japanese (`ja`), and Ukrainian (`uk`).
- **New webmail selector profiles**: Fastmail (`fastmail`), AOL Mail (`aol`), and GMX / Mail.com (`gmx`), plus localized relative & absolute timestamp parsing for DE/FR/ES/PL/UK/TR.
- **2FA import & ecosystem presets**: added Ente Auth plaintext and KeePassXC CSV/XML export import; added Atlassian (Jira / Confluence / Bitbucket), Linear, Sentry, Twilio / SendGrid, Railway / Render, Shopify, Netlify, and DigitalOcean domain matching presets.
- **Security hardening**: upgraded PBKDF2 to 600,000 iterations for new PIN-protected 2FA vaults (backwards-compatible with legacy vaults), hardened `unwrapLink()` for nested redirectors with HTTPS enforcement at every hop, and added inline confirmation warning before exporting unencrypted 2FA secrets.
- **Testing & CI**: added TypeScript public API typecheck in CI, expanded unit tests for `unwrapLink`, `otpauth-migration://`, Phishing Guard IDN/homograph detection, nested HTML table links, and hyphenated/alphanumeric OTP codes; added `Contributor Limits` workflow and updated `CONTRIBUTING.md` & `README.md`.

### Fixed
- **Webmail**: kept the 4 newest expanded messages in Gmail threads, improved Outlook selector & row-label parsing, and rejected localized old units before the clock fallback.
- **Tests**: stabilized Dual Fill TOTP polling tests near period boundaries.

## [1.4.1] - 2026-11-23
- Clarified data handling for Chrome Web Store review and stabilized local release packaging.

## [1.4.0] - 2026-11-18
- Added offline `Ed25519` Pro license verification (`CS1-...`), Free/Pro separation, and local webmail tab reader improvements.

## [1.3.0] - 2026-11-18
- Added Multi-Cell Paste helper, Withdrawal details check, and manual field picker.

## [1.2.0] - 2026-11-18
- Added Smart Grace Wait (`≤ 3s`), local Phishing Guard (clone/homograph detection), and Dual Fill (`Email + 2FA`).

## [1.1.0] - 2026-11-18
- Added full built-in Local 2FA Authenticator (TOTP), offline QR scanner/generator, clock skew sync, and bulk import/export.

## [1.0.1] - 2026-11-18
- Added local multi-mail webmail tab reading, activation-link detection, and zero-backend architecture.
