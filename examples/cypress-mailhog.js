/**
 * Example: Using `codesnap-otp` in a Cypress E2E test with Mailhog
 * to extract an email verification code or confirmation link without brittle regexes.
 *
 * Run Mailhog locally (http://localhost:8025) and install:
 *   npm install -D cypress codesnap-otp
 */
import { extractVerification, generateTotpCode, parseTotpInput } from '../lib/index.js';

/**
 * Polls Mailhog's API until a verification email arrives and returns
 * the highest-confidence OTP code or confirmation link for `origin`.
 * Call it from a Cypress `cy.task()`:
 *
 *   cy.task('waitForVerificationEmail', { origin: 'https://app.example.com' })
 *
 * (Mailhog v2 API: GET /api/v2/messages lists messages; the body of a
 * message is returned in the list response, so no second call is needed.)
 */
export async function waitForVerificationEmail({
  mailhogUrl = 'http://localhost:8025',
  origin = 'https://app.example.com',
  timeoutMs = 15_000
} = {}) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const res = await fetch(`${mailhogUrl}/api/v2/messages?limit=5`);
    const { items = [] } = await res.json();

    for (const message of items) {
      const result = extractVerification(
        {
          id: message.ID ?? '',
          from: message.From?.Mailbox ? `${message.From.Mailbox}@${message.From.Domain}` : '',
          subject: message.Content?.Headers?.['Subject']?.[0] ?? '',
          body: message.Content?.Body ?? '',
          html: message.MIME?.Parts?.find((part) =>
            part.Headers?.['Content-Type']?.[0]?.includes('text/html')
          )?.Body ?? '',
          timestamp: Date.now()
        },
        { origin }
      );

      if (result.code || result.link) {
        return result;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`Timed out waiting for verification email for ${origin}`);
}

/**
 * Task-side helper for Cypress: wraps `waitForVerificationEmail` so it can
 * be registered in `cypress.config.js`:
 *
 *   on('task', { waitForVerificationEmail })
 */
export async function cypressWaitForVerificationEmail(config) {
  return waitForVerificationEmail(config);
}

/**
 * Usage in a test: fill the login form, wait for the mail, submit the code,
 * then complete 2FA with a stored TOTP secret.
 *
 *   it('verifies the account email and completes 2FA', () => {
 *     cy.visit('/signup');
 *     cy.get('[data-testid=email]').type('user@example.com');
 *     cy.get('[data-testid=submit]').click();
 *
 *     cy.task('waitForVerificationEmail', { origin: 'https://app.example.com' })
 *       .then(({ code }) => {
 *         cy.get('[data-testid=verification-code]').type(code);
 *         cy.get('[data-testid=verify]').click();
 *       });
 *
 *     const otp = generateTotpCode(parseTotpInput('JBSWY3DPEHPK3PXP'));
 *     cy.get('[data-testid=totp-code]').type(otp);
 *     cy.get('[data-testid=sign-in]').click();
 *     cy.contains('Welcome back');
 *   });
 */
