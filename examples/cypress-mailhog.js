/**
 * Example: Using `codesnap-otp` inside Cypress E2E tests with Mailhog.
 *
 *  1. Run Mailhog locally:  docker run -p 1025:1025 -p 8025:8025 mailhog/mailhog
 *  2. Install:              npm install -D cypress codesnap-otp
 *  3. In cypress.config.js: setupNodeEvents(on) { for (const [name, fn] of Object.entries(cypressTasks())) on('task', { [name]: fn }); }
 *  4. In a spec:            const { code, link } = await cy.task('mailhog:verification', { to: 'you@example.com', origin: 'https://app.example.com' });
 */
import { extractVerification, generateTotpCode, parseTotpInput } from '../lib/index.js';

const MAILHOG_API = 'http://localhost:8025/api/v2';

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Mailhog request failed: ${response.status}`);
  return response.json();
}

/** Walk a Mailhog v2 MIME tree and collect text/plain + text/html bodies. */
function collectBodies(part, text = [], html = []) {
  const contentType = String(part?.ContentType ?? '');
  if (contentType.startsWith('text/plain')) text.push(part?.Content?.Body ?? '');
  if (contentType.startsWith('text/html')) html.push(part?.Content?.Body ?? '');
  for (const child of part?.MIME?.Parts ?? []) collectBodies(child, text, html);
  return { text: text.join('\n'), html: html.join('\n') };
}

function mailbox({ Mailbox = '', Domain = '' } = {}) {
  return Mailbox && Domain ? `${Mailbox}@${Domain}` : '';
}

/**
 * Poll Mailhog's HTTP API until a verification email arrives and return the
 * highest-confidence OTP code or confirmation link for `origin`.
 */
export async function waitForVerificationEmail({
  to = '',
  origin = 'https://app.example.com',
  timeoutMs = 15_000
} = {}) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const { items = [] } = await fetchJson(`${MAILHOG_API}/messages?limit=10`);

    for (const item of items) {
      if (to && !(item.To ?? []).some((recipient) => mailbox(recipient) === to)) continue;

      const full = await fetchJson(`${MAILHOG_API}/message/${item.ID}`);
      const { text, html } = collectBodies(full?.MIME);

      const result = extractVerification(
        {
          id: String(full.ID ?? item.ID),
          from: mailbox(full?.From),
          subject: full?.Content?.Headers?.['Subject']?.[0] ?? '',
          body: text,
          html,
          timestamp: Date.now()
        },
        { origin }
      );

      if (result.code || result.link) return result;
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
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

/** Ready-to-use Cypress task map (register in setupNodeEvents). */
export function cypressTasks() {
  return {
    'mailhog:verification': (opts) => waitForVerificationEmail(opts),
    'totp:code': (uriOrSecret) => getTestTotpCode(uriOrSecret)
  };
}
