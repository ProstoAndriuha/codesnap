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

### Testing Firefox for Android

The Firefox build targets desktop Firefox (`gecko.strict_min_version`) and Firefox for Android 142+ (`gecko_android.strict_min_version`). On mobile there is no `Alt+Shift+V` shortcut, no right-click context menu, and no popup window API, so CodeSnap hides the hotkey hint and falls back to opening the Authenticator in a tab.

1. Build the Firefox package: `npm run build:firefox` (writes `dist-firefox/manifest.json`).
2. Enable developer mode on the phone: **Firefox for Android → Settings → About Firefox**, tap the logo 5 times.
3. Serve the build over HTTPS or copy it to the device, then open **about:debugging → This Firefox → Load Temporary Add-on** and pick `dist-firefox/manifest.json` (Firefox Nightly/Beta 142+).
4. Open a login page with a code field and check that the inline chip and panel fit a narrow portrait screen without horizontal scrolling, and that tapping the chip opens a readable panel.
5. Open the popup and the Authenticator view; confirm buttons are comfortably tappable and the "Alt+Shift+V" hint is hidden.
6. If `contextMenus` or `commands` is unavailable, nothing should throw: the extension still fills codes from the popup and the inline chip.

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
