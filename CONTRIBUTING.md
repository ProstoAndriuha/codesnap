# Contributing to CodeSnap

Thanks for helping build **CodeSnap**! Everything runs **100% locally in the browser** (zero backend servers, zero stored mail passwords), and most contributions take just one file + one test.

Pick any [`good first issue`](https://github.com/ProstoAndriuha/codesnap/labels/good%20first%20issue) or open an issue before making large architectural changes.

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
