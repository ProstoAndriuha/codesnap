# Smart Polling design

Status: implemented in `src/smart-polling.js` (pure scheduling logic),
wired in `src/background.js`, `src/content.js` and `src/popup.js`.

## Problem

A background poller that only runs while an OTP `<input>` is currently
detected looks efficient and still misses real codes:

- Magic-link pages ("Check your email") often have no input at all.
- SPAs swap screens after a submit; right after login there is a gap
  where neither the old nor the new screen has mounted its field.
- Logins span tabs: the user requests a code in tab A, then switches to
  tab B. Polling keyed to a single tab loses the flow.
- Custom OTP widgets and delayed inputs mount seconds after the page
  (or the route) appears. A one-shot check at page load misses them.

Smart Polling therefore has one hard rule: **fail open**. Whenever
verification intent is plausible, or whenever the state is simply
unknown, poll fast. Idle tiers are earned only by positive evidence
that no verification flow is active. A missed OTP is far more costly
than an extra mail check; an extra check is only a local read.

## Signals

The background worker keeps one in-memory `SmartPolling` state and
feeds it signals. No URLs or page content leave the browser; signals
are tab ids, origins, URLs already visible to the extension, field
types, and timestamps.

| Signal | Source | Meaning |
| --- | --- | --- |
| `field_detected` | content script (`detectAll` in `paint()`), or `FIELD_STATUS` | An email/unknown OTP field is mounted in this tab. |
| `link_prompt_detected` | content script (`detectLinkPrompt`) | A "check your email" / magic-link page with no input. |
| `no_field` | content script, or `FIELD_STATUS` with `detected: false` | Positive evidence: this tab currently has no verification field. |
| `recent_submit` | content script (form submit, or send/resend-code click) | The user just asked for a code, before the next screen mounts. |
| `popup_opened` / `popup_closed` | popup (`POLL_SIGNAL`) | Manual intent; opens a 2-minute manual boost. |
| `hotkey` | background `commands` listener (`Alt+Shift+V`) | Manual intent; same boost, and the existing quick-fill runs now. |
| `tab_activated` | background `tabs.onActivated` | Cross-tab flow: the user switched to this tab; its field status is re-checked. |
| `navigation` / `tab_url_changed` | background `tabs.onUpdated`, content SPA href change | Route change, including SPA `pushState` navigations. |
| `unknown` | `FIELD_STATUS` unanswered | Content script has not reported yet; treated as plausible intent. |
| `tab_closed` | background `tabs.onRemoved` | Forget the tab so it cannot pin the tier. |

Content scripts deduplicate signals per tab/URL/field kind, so DOM
mutation storms do not spam the background worker. A changed
`location.href` (SPA route) resets the dedupe key.

## Tiers

| Tier | Interval | Entered when |
| --- | --- | --- |
| fast | 3 s | Any email OTP field or link prompt in any open tab; popup open; manual boost (popup/hotkey within 2 minutes); a form submit within 2 minutes; a recent navigation to an auth-like URL; an activated tab whose status is not known yet; or no signals received at all since worker start. |
| slow | 60 s | No fast reason, but a known tab sits on an auth-like URL (`login`, `sign-in`, `verify`, `check-email`, `reset`, `2fa`, ...) with no field detected yet. This is the delayed-input / SPA / missed-detection tier. |
| idle | 300 s | Every known tab explicitly reported `no_field` on a non-auth URL, no boost, no recent submit, popup closed. Idle browsing therefore polls at most once per 5 minutes, and in practice not at all: with no waiting session there is nothing to poll. |

Auth-like URL detection (`isAuthLikeUrl`) covers login, sign-in/up,
register, verify/verification, confirm, check-email, magic-link,
reset/forgot-password, 2FA/MFA/TOTP/OTP and auth routes in the path
or query. It only ever *raises* the tier (slow, or fast when recent);
it never lowers it.

Authenticator-app and SMS fields are detected OTP fields, but they
never need a mail poll (`search()` answers `not_email` for them), so
they do not by themselves pin the fast tier. TOTP refresh stays local
and is unaffected.

## Wake-up triggers (zero timer wait)

These run a check immediately instead of waiting for the next tick:

- **Popup opens** (`popup_opened`): the popup's own `searchLatest()`
  already starts with a delay-0 check; the background records the
  manual boost and re-checks any waiting session for that tab.
- **`Alt+Shift+V`** (`hotkey`): the background records the boost and
  the existing quick-fill performs its immediate search first, exactly
  as before.
- **Newly detected field / link prompt** (`field_detected`,
  `link_prompt_detected`): the reporting content script runs its
  automatic watch in the same paint tick (delay 0). The background
  records fast tier so its retries and the background tick stay fast.
- **Tab becomes active with an OTP field** (`tab_activated`): if the
  background already knows the tab is detected, or does not know yet,
  it re-checks immediately (querying `FIELD_STATUS` first when
  unknown) and re-polls a waiting session for that tab.
- **Recent submit** (`recent_submit`): re-polls a waiting session for
  that origin immediately, covering the gap before the next screen
  mounts.

Wake re-polls only touch sessions already in `waiting` state and skip
muted origins, matching the existing webmail push rules. Concurrent
wakes for the same session are coalesced.

## Background tick and the existing loops

There are three cadence drivers, all reading the same tier:

1. The content-script automatic watch (`watch()` in `content.js`)
   keeps its existing bounded retry burst, but each retry after the
   first uses the `polling.nextDelayMs` returned with the search
   response when present (fast tier keeps it snappy; a slow answer
   stretches it instead of hammering).
2. The popup `searchLatest()` loop does the same.
3. A background alarm (`codesnap-smart-poll`, 30 s, the MV3 minimum
   period) plus the existing 60 s housekeeping interval re-evaluate
   the tier and, when due (`isPollDue`), re-poll waiting sessions
   once. Fast sessions are due at every tick, slow sessions every
   other tick, idle sessions at most every 5 minutes. When the burst
   in (1) has ended and the chip shows "Retry", this tick is what
   still delivers a late-arriving code via the normal `CODE_FOUND`
   push instead of stranding the user.

Search responses (`SEARCH_INLINE`, `SEARCH_POPUP`) carry a `polling`
object `{tier, intervalMs, nextDelayMs, reasons, manualBoostUntil}`.
Older callers that ignore it are unaffected.

## No regressions

- Webmail tab push (`WEBMAIL_PUSH` handling) is untouched: it is
  event-driven and free, and Smart Polling treats it as a delivery
  channel, not a polling source.
- Manual search, quick-fill, insertion, phishing guard and session
  scoping are unchanged. Background-initiated re-polls go through the
  same `search()` path with the session's own origin/field binding.
- If anything about the new state is missing or malformed, evaluation
  returns fast tier (`unknown_state_fail_open` /
  `no_signals_fail_open`), never idle.

## Limits

- MV3 service workers can be terminated; an alarm re-awakens the
  worker, and a fresh worker starts with empty state, which fails
  open to fast tier until content scripts report again.
- The platform alarm floor (30 s) bounds background re-poll cadence;
  sub-30 s cadence comes from the content/popup loops and wake
  triggers, which is where real flows need it.
- Auth-like URL matching is a heuristic used only as a floor-raiser.
  Detection misses degrade to slow tier (60 s), and webmail push
  still delivers instantly for waiting sessions.

## Tests

`test/smart-polling.test.js` covers the pure state machine (every
tier transition and wake kind, expiry of boosts/submits/unknown tabs,
cross-tab forgetting, fail-open cases) and a background integration
test proving that a submit wake immediately re-polls a waiting
session and pushes the found code, and that popup/hotkey signals put
search responses in the fast tier with a manual boost.
