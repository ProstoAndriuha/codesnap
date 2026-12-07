/**
 * Example: Using `codesnap-otp` in a Playwright E2E test with Mailpit (or Mailhog)
 * to extract an email verification code or confirmation link without brittle regexes.
 *
 * Run Mailpit locally (http://localhost:8025) and install:
 *   npm install -D playwright codesnap-otp
 */
import { extractVerification, generateTotpCode, parseTotpInput } from '../lib/index.js';

/**
 * Polls Mailpit's HTTP API until a verification email arrives and returns
 * the highest-confidence OTP code or confirmation link for `origin`.
 */
export async function waitForVerificationEmail({
  mailpitUrl = 'http://localhost:8025',
  origin = 'https://app.example.com',
  timeoutMs = 15_000
} = {}) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const listRes = await fetch(`${mailpitUrl}/api/v1/messages?limit=5`);
    const { messages = [] } = await listRes.json();

    for (const summary of messages) {
      const msgRes = await fetch(`${mailpitUrl}/api/v1/message/${summary.ID}`);
      const full = await msgRes.json();

      const result = extractVerification(
        {
          id: summary.ID,
          from: full.From?.Address ?? '',
          subject: full.Subject ?? '',
          body: full.Text ?? '',
          html: full.HTML ?? '',
          timestamp: Date.parse(full.Date) || Date.now()
        },
        { origin }
      );

      if (result.code || result.link) {
        return result;
      }
    }

    await new Promise(resolve => setTimeout(resolve, 500));
  }

  throw new Error(`Timed out waiting for verification email for ${origin}`);
}

/**
 * Generates a fresh 2FA TOTP code from an `otpauth://` URI or Base32 secret
 * stored in CI environment variables (e.g. `process.env.E2E_TOTP_URI`).
 */
export async function getTestTotpCode(uriOrSecret) {
  const entry = parseTotpInput(uriOrSecret);
  const { code } = await generateTotpCode(entry);
  return code;
}
