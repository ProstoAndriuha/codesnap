# Contributing to CodeSnap

Thanks for helping build **CodeSnap**! Everything runs **100% locally in the browser** (zero backend servers, zero stored mail passwords), and most contributions take just one file + one test.

Pick any [`good first issue`](https://github.com/ProstoAndriuha/codesnap/labels/good%20first%20issue) if this is your **first contribution** to CodeSnap, or open an issue before making large architectural changes.

> **Fair-play limits for contributors:**
> - **`good first issue` tasks are reserved for first-time contributors** (0 merged PRs in this repo yet). Once your first PR is merged, please pick [`help wanted`](https://github.com/ProstoAndriuha/codesnap/labels/help%20wanted) issues without `good first issue` so newcomers have a chance.
> - Please keep at most **2 open PRs** at a time.

## 5-Step Quickstart

1. **Fork & clone** the repository:
   ```bash
   git clone https://github.com/<your-username>/codesnap.git
   cd codesnap
   ```
2. **Install dependencies** (Node.js 20+):
   ```bash
   npm ci
   ```
3. **Create a branch** for your change:
   ```bash
   git checkout -b feat/your-topic
   ```
4. **Edit & verify locally**:
   ```bash
   npm run lint
   npm test
   npm run build
   ```
5. **Open a Pull Request** against `main` referencing the issue number (`Closes #123`).

---

## Easiest Ways to Contribute

| Track | What to edit | How it is tested |
| :--- | :--- | :--- |
| **1. UI Translations (`i18n`)** | Copy `_locales/en/messages.json` to `_locales/<lang>/messages.json` and translate every `"message"` value | `test/locales.test.js` checks JSON validity, key parity with `en`, and placeholder tokens |
| **2. Site & Ecosystem Presets** | Add an entry to `ECOSYSTEMS` in `src/core.js` (`siteDomains`, `mailDomains`, `aliases`) | Add a matching assertion in `test/smart-matching.test.js` |
| **3. Webmail Providers & Timestamps** | Add host/selectors in `src/webmail.js` & `LOCAL_MAIL_PROVIDERS` in `src/local-mail.js`, or localized relative dates in `parseRelativeTimestamp()` | Add a jsdom fixture test in `test/webmail.test.js` |
| **4. OTP & Activation Link Fixtures** | Add realistic edge-case email/HTML fixtures | Add test cases in `test/core.test.js` or `test/activation-links.test.js` |

---

## How to Update Webmail Selectors

Most webmail contributions fix or extend the `SELECTORS` profiles in `src/webmail.js`. This guide covers the whole loop: finding a stable selector, wiring it in, and proving it with a fixture.

### 1. Finding stable selectors in DevTools

Webmail UIs change often, and their generated class names (for example Outlook's `.OZZZK`, `.lDdSm`) are re-rolled on every deployment. Prefer stable attributes, in this order:

1. `data-testid` / `data-test-id` attributes (Yandex, Outlook and Yahoo expose many).
2. `role` and `aria-*` attributes (`role="option"`, `aria-label`, `aria-level`).
3. `id` attributes (less common, but stable when present).

Avoid bare class names and tag-position selectors like `span` alone. In DevTools: right-click the element → **Inspect**, then try the candidate in the Console:

```js
document.querySelectorAll('[data-testid="MessageSubject"]')
```

Each entry in a `SELECTORS` field is an array tried **in order**; the first element found wins. Put the most precise, stable selector first and progressively looser fallbacks after it. Check the page in a private window and, if you can, another UI language: localized `aria-label` text (for example Outlook's `"Message body"` vs `"Текст сообщения"`) breaks for other languages, so attribute *values* that are localized are not stable either.

### 2. What each `SELECTORS` field means

A profile is a set of selector arrays for one provider. `rows`/`row*` describe the message **list**; the rest describe the **open message**.

| Field | What it selects | Notes |
| :--- | :--- | :--- |
| `account` | The signed-in account element (email in an `aria-label` or `title`) | The email is extracted with `extractEmailAddress()` |
| `subject` | The open message's subject heading | Fallback `h1`, `h2` |
| `sender` | The open message's sender element | Fallback `[email]`, `[data-email]`, `[title*="@"]` |
| `time` | The open message's timestamp | Fed to `parseRelativeTimestamp()` |
| `body` | The open message body container(s) | First selector with matches wins; at most 4 bodies are read |
| `rows` | Message-list row elements | First selector with matches wins; at most 25 rows are scanned |
| `rowSender` / `rowSubject` / `rowSnippet` / `rowTime` | Per-row sender / subject / preview / time | Fallbacks: `[email]`/`[title*="@"]`/`span`, `[role="link"]`/`a`/`span`, none, `time` |
| `rowUnread` | A single selector **string** (may be comma-separated) marking an unread row | Matched against the row and its children |

When a provider has no profile at all — or a field is missing from one — the code falls back to these generic selectors: `account` `[aria-label*="@"]`/`[title*="@"]`, `subject` `h1`/`h2`, `sender` `[email]`/`[data-email]`/`[title*="@"]`, `time` `time`, `body` `[role="main"] article`/`[role="main"] [data-message-id]`/`[role="main"]`, `rows` `[role="row"]`/`[role="listitem"]`, `rowTime` `time`. Unread rows also fall back to an `unread`/`непрочитан` check on the row's `aria-label`.

### 3. Sanitizing a DOM snippet into a test fixture

Fixtures for `test/webmail.test.js` are small jsdom HTML strings. When you copy real markup out of DevTools (right-click the subtree → **Copy → Copy outerHTML**):

1. Keep only the smallest subtree that contains the target elements (subject, body, rows).
2. Replace real addresses and codes with placeholders: `someone@example.com`, `483921`.
3. Remove `<script>`, `<style>`, `<svg>` payloads, `data:` URIs and inline event handlers (`onclick`, …).
4. Keep only the attributes your selectors match on; strip `style`, `class` noise and deep wrapper `<div>`s.
5. Add the fixture as a test case in `test/webmail.test.js` that asserts the extracted `from`/`subject`/`body`/`timestamp`.

### 4. Testing your change

```bash
# Iterate on the fixture
node --test test/webmail.test.js

# Full verification before opening a PR
npm run lint && npm test && npm run build
```

Manual check: `npm run build`, then `chrome://extensions` → **Developer mode** → **Load unpacked** → the `dist/` folder (the repo root works too and keeps the same extension ID). Open your webmail tab and press **`Alt+Shift+V`** (or right-click → CodeSnap) to fill the latest code found in the open tab.

---

## Testing in Firefox

1. Build the Firefox MV3 bundle:

   ```bash
   npm run build:firefox
   ```

2. In Firefox Desktop (140+), open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select `dist-firefox/manifest.json`.

After changing code, rebuild and click **Reload** on the CodeSnap card.
Temporary add-ons are removed when Firefox restarts.

### Firefox OAuth Redirect URIs

- Firefox does not implement `chrome.identity.getAuthToken()`. CodeSnap automatically uses `chrome.identity.launchWebAuthFlow()` with `chrome.identity.getRedirectURL()`.
- Firefox's redirect URL uses the `https://<uuid>.extensions.allizom.org/` domain (and `.../outlook` for Microsoft Outlook PKCE). When configuring custom Google or Microsoft OAuth clients for Firefox, register the exact URL returned by `chrome.identity.getRedirectURL()` as an authorized redirect URI.
- Local webmail tab reading (Gmail, Outlook, Yandex, Yahoo, Proton, Mail.ru, iCloud, Fastmail, etc.) and the built-in 2FA Authenticator work 100% locally without any OAuth client setup.

### Testing in Firefox for Android (142+)

1. Build the Firefox bundle (`npm run build:firefox`).
2. Enable USB debugging on Android and connect the device (`adb devices`).
3. Run with `web-ext`:

   ```bash
   npx web-ext run -t firefox-android --adb-device <device-id> --source-dir dist-firefox
   ```

4. Desktop-only APIs (`contextMenus`, `commands` keyboard shortcuts, `windows.create` popouts) degrade gracefully on Android, and the popup/authenticator UI adapts for narrow touch viewports.

### Packaging for Chrome Web Store & Firefox Add-ons (AMO)

```bash
npm run release:webstore   # Builds dist/ and ../CodeSnap-ChromeWebStore.zip (manifest key stripped)
npm run release:chrome     # Builds dist/ and ../CodeSnap-Chrome.zip (with manifest key for sideloading)
npm run release:firefox    # Builds dist-firefox/, validates AMO rules, and outputs ../CodeSnap-FirefoxAMO.zip + ../CodeSnap-FirefoxAMO-Source.zip
```

---

## Security & Architecture Rules

To keep CodeSnap safe for Chrome Web Store and Firefox Add-ons:

- **Zero external servers**: never add telemetry, analytics, or external backend calls.
- **Minimal permissions**: do not add broad `host_permissions` (`<all_urls>`, `*://*/*`) or `"tabs"` permission to `manifest.json`.
- **Keep release identity intact**: never modify `manifest.json`'s `"key"` or `"oauth2"` block (verified by `test/release-identity.test.js`).
- **No `eval` / unsafe HTML**: use `textContent` / DOM builders instead of `innerHTML` for untrusted email content.

## Running Targeted Tests

```bash
# Run a single test file while iterating
node --test test/locales.test.js
node --test test/smart-matching.test.js
node --test test/webmail.test.js

# Full verification before opening a PR
npm run lint && npm test && npm run build
```
