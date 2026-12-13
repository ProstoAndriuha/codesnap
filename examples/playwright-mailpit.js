/**
 * Example: Using `codesnap-otp` in a Playwright E2E test with Mailpit (or Mailhog)
 * to extract an email verification code or confirmation link without brittle regexes.
 *
 * Run Mailpit locally (http://localhost:8025) and install:
 *   npm install -D playwright codesnap-otp
 */
import { extractVerification, fetchMailHogMessages, fetchMailpitMessages, generateTotpCode, parseTotpInput } from '../lib/index.js';

/**
 * Polls Mailpit's HTTP API until a verification email arrives and returns
 * the highest-confidence OTP code or confirmation link for `origin`.
 * Swap `fetchMailpitMessages` for `fetchMailHogMessages` to target MailHog.
 */
export async function waitForVerificationEmail({
  mailpitUrl = 'http://localhost:8025',
  origin = 'https://app.example.com',
  to,
  timeoutMs = 15_000
} = {}) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const messages = await fetchMailpitMessages({ baseUrl: mailpitUrl, to, limit: 5 });

    for (const message of messages) {
      const result = extractVerification(message, { origin });
      if (result.code || result.link) {
        return result;
      }
    }

    await new Promise(resolve => setTimeout(resolve, 500));
  }

  throw new Error(`Timed out waiting for verification email for ${origin}`);
}

/**
 * Same polling flow against a MailHog server (`/api/v2/messages`).
 */
export async function waitForMailHogVerificationEmail({
  mailhogUrl = 'http://localhost:8025',
  origin = 'https://app.example.com',
  to,
  timeoutMs = 15_000
} = {}) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const messages = await fetchMailHogMessages({ baseUrl: mailhogUrl, to, limit: 5 });

    for (const message of messages) {
      const result = extractVerification(message, { origin });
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
