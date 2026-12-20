# Changelog

All notable changes to **CodeSnap** are documented in this file.

## [Unreleased]

## [1.6.0] - 2026-12-20

### Added
- **Full Firefox MV3 & Firefox for Android support**: updated `scripts/build-firefox.js` to strip Chrome-only manifest keys (`minimum_chrome_version`, `key`, `oauth2`), omit `offscreen.*`, declare AMO `data_collection_permissions: { required: ["none"] }`, target Firefox Desktop `140.0+` and Firefox for Android `142.0+` (`gecko_android`), and add mobile responsive & touch-target CSS (`src/popup.css`, `src/content.js`).
- **Cross-platform Chrome Web Store & Firefox AMO packagers**: added zero-dependency Node.js packagers (`scripts/package-webstore.js`, `scripts/package-chrome.js`, `scripts/package-firefox.js`, `scripts/zip-utils.js`) with `npm run release:webstore`, `npm run release:chrome`, `npm run release:firefox`, and `npm run release:all`, plus `web-ext lint` in CI and Firefox MV3 smoke tests (`scripts/browser-smoke-firefox.js`).
- **Smart Polling & Gmail sync reliability**: added adaptive Smart Polling backoff (#198, PR #220), incremental Gmail sync via Gmail History API (#197, PR #219), and automatic cooldown on Gmail 403/429 rate-limit/quota responses (#196, PR #226).
- **Library async helpers & IMAP**: added `otpAfter()` / `waitForVerification()` async polling helpers with `AbortSignal` and `VerificationTimeoutError` (#199, PR #227) and zero-dependency `node:tls` IMAP mailbox helper (`lib/imap.js`, #169, PR #175).
- **2FA imports & UI language switcher**: added andOTP, Stratum, and Proton Authenticator JSON export import (#210, PR #213); added manual UI language selector across all 6 locales (`en`, `ru`, `uk`, `es`, `ja`, `ko`) plus Auto fallback (#178, PR #180).
- **Ecosystem presets, security & docs**: added Cursor and Auth0/Okta domain matching presets (PR #173), strict locale key rejection in tests (#165, PR #211), RepoGuard security workflow with SHA-pinned GitHub Actions, `CODE_OF_CONDUCT.md`, `GOVERNANCE.md`, `.github/FUNDING.yml`, and Firefox Desktop/Android build, OAuth redirect URI, and store packaging guides (PR #212).

### Fixed
- **Firefox MV3 compatibility**: added background-page DOM clipboard fallback for `COPY_CLIPBOARD` and 45s auto-clear without `chrome.offscreen` (#121); persisted `SessionStore` and `webmailTabs` across MV3 Event Page suspension via `chrome.storage.session` and `chrome.alarms` (#122); guarded Chrome-only `chrome.identity.getAuthToken`/`removeCachedAuthToken` and `chrome.storage.local.setAccessLevel` with browser-neutral auth error messages (#123); requested optional host permissions in the foreground popup submit handler before messaging background (#124); fixed extension sender URL checks to support `moz-extension://` alongside `chrome-extension://`.
- **Activation link detection**: ignored documentation link prompts in `src/fields.js` (#177, PR #179).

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
