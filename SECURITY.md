# Security Policy

## Local-First Security Architecture

CodeSnap is designed so that all mail parsing, OTP extraction, and 2FA secret storage happen **100% locally in your browser**:

- **Zero external servers:** CodeSnap sends no telemetry, no analytics, and never transmits emails, TOTP secrets, or license keys to any CodeSnap backend.
- **Encrypted 2FA Vault (`AES-256-GCM`):** TOTP secrets are encrypted at rest with `AES-256-GCM` inside `chrome.storage.local` (restricted to `TRUSTED_CONTEXTS` so page scripts cannot access it). When PIN protection is enabled, the encryption key is derived via `PBKDF2-SHA256` (150,000 iterations) and kept only in `chrome.storage.session` while unlocked.
- **Clipboard & UI Hygiene:** Copied OTP codes and Base32 setup keys are automatically scheduled to clear from the clipboard after **45 seconds**, and QR / secret-key transfer previews auto-hide after **60 seconds**.
- **Phishing Guard & Minimal Permissions:** CodeSnap checks lookalike/homograph domains before autofill, never submits forms or opens activation links without an explicit click, and avoids broad `host_permissions` or the `"tabs"` permission.

## Reporting a Vulnerability

Please **do not** report security vulnerabilities, exploit PoCs, or sensitive findings in public GitHub Issues.

Instead:
1. Use GitHub's **Private Vulnerability Reporting** ("Security" → "Advisories" → "Report a vulnerability") on [`ProstoAndriuha/codesnap`](https://github.com/ProstoAndriuha/codesnap/security), **or**
2. Contact `@ProstoAndriuha` directly with reproduction details and affected version.

We aim to acknowledge reports within 48 hours and coordinate a fix before public disclosure.
