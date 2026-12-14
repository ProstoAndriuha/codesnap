import { CODE_MAX_AGE_SECONDS } from './core.js';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
const PROFILE_API = 'https://gmail.googleapis.com/gmail/v1/users/me/profile';
const HISTORY_API = 'https://gmail.googleapis.com/gmail/v1/users/me/history';

function decodeBase64Url(input) {
  const binary = atob(input.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(binary, char => char.charCodeAt(0)));
}

function collectParts(payload, plainParts, htmlParts) {
  if (!payload) return;
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    plainParts.push(decodeBase64Url(payload.body.data));
  } else if (payload.mimeType === 'text/html' && payload.body?.data) {
    htmlParts.push(decodeBase64Url(payload.body.data));
  }
  for (const part of payload.parts ?? []) collectParts(part, plainParts, htmlParts);
}

function bodyParts(payload) {
  const plainParts = [];
  const htmlParts = [];
  collectParts(payload, plainParts, htmlParts);
  const rawHtml = htmlParts.filter(Boolean).join('\n');
  const html = rawHtml
    ? rawHtml.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').slice(0, 122_880)
    : '';
  const plain = plainParts.filter(Boolean).join('\n');
  const text = plain || (html ? html.replace(/<[^>]*>/g, ' ') : '');
  return { text, html };
}

let lastSkewSavedAt = 0;
let lastSkewSavedVal = null;

function captureServerDateSkew(response, reqStart, reqEnd) {
  const dateHeader = response?.headers?.get?.('Date') || response?.headers?.get?.('date');
  if (!dateHeader || reqEnd - reqStart > 8000) return;
  const serverMs = Date.parse(dateHeader);
  if (!Number.isFinite(serverMs)) return;
  const localMid = Math.round((reqStart + reqEnd) / 2);
  const skewSec = Math.round((serverMs - localMid) / 1000);
  if (Math.abs(skewSec) > 86_400) return;
  if (reqEnd - lastSkewSavedAt > 60_000 || lastSkewSavedVal === null || Math.abs(skewSec - lastSkewSavedVal) >= 5) {
    lastSkewSavedAt = reqEnd;
    lastSkewSavedVal = skewSec;
    globalThis.chrome?.storage?.local?.set?.({
      detectedClockSkewSec: skewSec,
      detectedClockSkewAt: reqEnd
    })?.catch?.(() => {});
  }
}

export const GMAIL_COOLDOWN_BASE_MS = 30_000;
export const GMAIL_COOLDOWN_MAX_MS = 15 * 60_000;
const RETRY_AFTER_MAX_MS = 60 * 60_000;
const RATE_LIMIT_REASON = /rate_?limit|userrate|quota/i;
const COOLDOWN_STORAGE_KEY = 'gmailCooldown';

let cooldownUntil = 0;
let cooldownStrikes = 0;
let cooldownHydrated = false;

// Gmail reports per-user and per-project throttling as HTTP 403 or 429 with a JSON body such as
// { error: { errors: [{ reason: 'userRateLimitExceeded' }] } } or { error: { status: 'RESOURCE_EXHAUSTED' } }.
export function gmailRateLimitReason(body) {
  const error = body && typeof body === 'object' ? body.error : null;
  if (!error || typeof error !== 'object') return null;
  const reasons = [...(Array.isArray(error.errors) ? error.errors : []), ...(Array.isArray(error.details) ? error.details : [])]
    .map(item => item?.reason)
    .filter(reason => typeof reason === 'string');
  const hit = reasons.find(reason => RATE_LIMIT_REASON.test(reason));
  if (hit) return hit;
  return error.status === 'RESOURCE_EXHAUSTED' ? 'RESOURCE_EXHAUSTED' : null;
}

export function parseRetryAfter(value, now = Date.now()) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  if (/^\d+(?:\.\d+)?$/.test(text)) return Math.round(Number(text) * 1000);
  const at = Date.parse(text);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

function retryAfterFromBody(body, now) {
  const match = /retry after (\S+)/i.exec(String(body?.error?.message ?? ''));
  return match ? parseRetryAfter(match[1].replace(/[.,;]+$/, ''), now) : null;
}

export function gmailCooldownMs(strike, retryAfterMs = null) {
  if (Number.isFinite(retryAfterMs) && retryAfterMs >= 0) return Math.min(RETRY_AFTER_MAX_MS, Math.max(1000, retryAfterMs));
  return Math.min(GMAIL_COOLDOWN_MAX_MS, GMAIL_COOLDOWN_BASE_MS * Math.pow(2, Math.max(0, strike - 1)));
}

export function getGmailCooldown(now = Date.now()) {
  const remainingMs = Math.max(0, cooldownUntil - now);
  return { active: remainingMs > 0, until: remainingMs > 0 ? cooldownUntil : 0, remainingMs };
}

export function resetGmailCooldown() {
  cooldownUntil = 0;
  cooldownStrikes = 0;
  cooldownHydrated = false;
}

export function describeGmailCooldown(remainingMs) {
  const seconds = Math.max(1, Math.ceil(remainingMs / 1000));
  if (seconds < 90) return `Gmail is busy. Checks will resume after ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`;
  return `Gmail is busy. Checks will resume after about ${Math.ceil(seconds / 60)} minutes.`;
}

// The MV3 service worker can be stopped mid-cooldown, so the deadline is mirrored to session storage.
async function hydrateCooldown() {
  if (cooldownHydrated) return;
  cooldownHydrated = true;
  try {
    const stored = (await globalThis.chrome?.storage?.session?.get?.(COOLDOWN_STORAGE_KEY))?.[COOLDOWN_STORAGE_KEY];
    if (Number.isFinite(stored?.until) && stored.until > cooldownUntil) {
      cooldownUntil = stored.until;
      cooldownStrikes = Math.max(cooldownStrikes, Number(stored.strikes) || 0);
    }
  } catch { /* In-memory cooldown still applies. */ }
}

function startCooldown(retryAfterMs, now = Date.now()) {
  if (now >= cooldownUntil) cooldownStrikes++;
  cooldownUntil = Math.max(cooldownUntil, now + gmailCooldownMs(cooldownStrikes, retryAfterMs));
  try {
    globalThis.chrome?.storage?.session?.set?.({ [COOLDOWN_STORAGE_KEY]: { until: cooldownUntil, strikes: cooldownStrikes } })?.catch?.(() => {});
  } catch { /* Best effort. */ }
  return cooldownUntil - now;
}

function rateLimitError(retryAfterMs) {
  const error = new Error('RATE_LIMIT');
  error.retryAfterMs = retryAfterMs;
  return error;
}

async function readErrorBody(response) {
  try { return typeof response.json === 'function' ? await response.json() : null; } catch { return null; }
}

export async function apiFetch(url, token, retries = 3) {
  await hydrateCooldown();
  let attempt = 0;
  while (true) {
    const cooldown = getGmailCooldown();
    if (cooldown.active) throw rateLimitError(cooldown.remainingMs);
    let response;
    let reqStart = Date.now();
    try {
      response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
    } catch {
      if (attempt < retries) {
        attempt++;
        const delay = Math.min(3000, 150 * Math.pow(2, attempt) + Math.random() * 50);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }
      throw new Error('GMAIL_UNAVAILABLE');
    }
    captureServerDateSkew(response, reqStart, Date.now());

    if (response.status === 403 || response.status === 429) {
      const now = Date.now();
      const body = await readErrorBody(response);
      const retryAfterMs = parseRetryAfter(response.headers?.get?.('Retry-After'), now) ?? retryAfterFromBody(body, now);
      if (gmailRateLimitReason(body) || (response.status === 429 && (retryAfterMs !== null || attempt >= retries))) {
        throw rateLimitError(startCooldown(retryAfterMs, now));
      }
    }

    if (response.status === 429 || (response.status >= 500 && response.status <= 504)) {
      if (attempt < retries) {
        attempt++;
        const retryAfter = response.headers?.get?.('Retry-After');
        const delay = retryAfter && !isNaN(Number(retryAfter))
          ? Number(retryAfter) * 1000
          : Math.min(3000, 150 * Math.pow(2, attempt) + Math.random() * 50);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }
      throw new Error('GMAIL_UNAVAILABLE');
    }

    if (response.status === 401) throw new Error('AUTH_EXPIRED');
    if (response.status === 403) throw new Error('PERMISSION_DENIED');
    if (response.status === 404 && url.startsWith(HISTORY_API)) throw new Error('HISTORY_EXPIRED');
    if (!response.ok) throw new Error('GMAIL_UNAVAILABLE');
    cooldownStrikes = 0;
    return response.json();
  }
}

export async function findMessages(token, sender = null, seenIds = [], maxAgeSeconds = CODE_MAX_AGE_SECONDS, broad = false) {
  const cutoff = Math.floor((Date.now() - (maxAgeSeconds + 60) * 1000) / 1000);
  const query = sender ? `from:${sender} after:${cutoff}` : broad ? `after:${cutoff}` : `after:${cutoff} {verification code otp security confirmation login sign-in authentication verify confirm activate activation magic link код verificare withdrawal вывод подтверждение активация ссылка пароль auth pin token}`;
  const list = await apiFetch(`${API}?${new URLSearchParams({ q: query, maxResults: sender ? '8' : broad ? '40' : '20', includeSpamTrash: 'true' })}`, token);
  const seen = new Set(seenIds);
  return loadMessages(token, (list.messages ?? []).map(({ id }) => id), seen);
}

async function loadMessages(token, ids, seen) {
  const loaded = await Promise.all([...new Set(ids)].filter(id => !seen.has(id)).map(async id => {
    const message = await apiFetch(`${API}/${encodeURIComponent(id)}?format=full`, token);
    if (message.labelIds?.includes('TRASH')) return null;
    const rawHeaders = message.payload?.headers ?? [];
    const headers = Object.fromEntries(rawHeaders.map(h => [h.name.toLowerCase(), h.value]));
    const authResults = rawHeaders
      .filter(h => /^(?:arc-)?authentication-results$/i.test(h.name))
      .map(h => h.value)
      .filter(Boolean)
      .join(' ');
    const parts = bodyParts(message.payload);
    return {
      id,
      from: headers.from ?? '',
      replyTo: headers['reply-to'] ?? '',
      authResults,
      subject: headers.subject ?? '',
      timestamp: Number(message.internalDate),
      body: parts.text,
      html: parts.html
    };
  }));
  return loaded.filter(Boolean);
}

export async function getGmailHistoryId(token) {
  const profile = await apiFetch(PROFILE_API, token);
  if (!/^\d+$/.test(String(profile.historyId ?? ''))) throw new Error('GMAIL_UNAVAILABLE');
  return String(profile.historyId);
}

export async function findHistoryMessages(token, historyId, seenIds = []) {
  const ids = [];
  let pageToken;
  let latestId = historyId;
  for (let page = 0; page < 3; page++) {
    const params = new URLSearchParams({ startHistoryId: historyId, historyTypes: 'messageAdded', maxResults: '100' });
    if (pageToken) params.set('pageToken', pageToken);
    const result = await apiFetch(`${HISTORY_API}?${params}`, token);
    for (const change of result.history ?? []) for (const added of change.messagesAdded ?? []) {
      if (added.message?.id) ids.push(added.message.id);
    }
    latestId = String(result.historyId ?? latestId);
    pageToken = result.nextPageToken;
    if (!pageToken) return { messages: await loadMessages(token, ids, new Set(seenIds)), historyId: latestId };
  }
  throw new Error('HISTORY_EXPIRED');
}

export async function getGmailProfile(token) {
  const profile = await apiFetch(PROFILE_API, token);
  if (!profile.emailAddress || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(profile.emailAddress)) throw new Error('GMAIL_UNAVAILABLE');
  return profile.emailAddress.toLowerCase();
}

// Latest Gmail historyId per account, persisted in chrome.storage.session so an
// incremental cursor survives service-worker restarts within the browser
// session but is dropped (and safely re-seeded) on a fresh browser session.
export const GMAIL_HISTORY_IDS_KEY = 'gmailHistoryIds';

let historyIdsWriteQueue = Promise.resolve();

function validHistoryId(value) {
  const id = String(value ?? '');
  return /^\d+$/.test(id) ? id : null;
}

async function readStoredHistoryIds() {
  try {
    const stored = await globalThis.chrome?.storage?.session?.get?.(GMAIL_HISTORY_IDS_KEY);
    const raw = stored?.[GMAIL_HISTORY_IDS_KEY];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw)
        .map(([email, id]) => [email, validHistoryId(id)])
        .filter(([email, id]) => email && id)
    );
  } catch {
    return {};
  }
}

// Serialize read-modify-write cycles so parallel per-account polls cannot
// clobber each other's cursor when writing the shared storage.session map.
function updateStoredHistoryIds(mutate) {
  const task = historyIdsWriteQueue.then(async () => {
    const next = mutate({ ...(await readStoredHistoryIds()) });
    try {
      await globalThis.chrome?.storage?.session?.set?.({ [GMAIL_HISTORY_IDS_KEY]: next });
    } catch { /* Persistence is best-effort; the next poll simply re-seeds. */ }
    return next;
  });
  historyIdsWriteQueue = task.catch(() => {});
  return task;
}

export async function getStoredGmailHistoryId(email) {
  if (!email) return null;
  return (await readStoredHistoryIds())[email] ?? null;
}

export async function setStoredGmailHistoryId(email, historyId) {
  const id = validHistoryId(historyId);
  if (!email || !id) return null;
  await updateStoredHistoryIds(current => ({ ...current, [email]: id }));
  return id;
}

export async function clearStoredGmailHistoryId(email) {
  if (!email) return;
  await updateStoredHistoryIds(current => {
    delete current[email];
    return current;
  });
}

// Poll one account: use history.list deltas when a stored cursor is available,
// otherwise (fresh session, or Gmail answered 404 for an expired cursor) fall
// back to the existing messages.list search and re-seed the cursor. Seeding
// happens before the list call so messages arriving during it are still
// covered by the next delta (seenIds dedupes the overlap). 429/403 handling
// stays inside apiFetch and propagates unchanged, without clearing the cursor.
export async function syncGmailMessages(token, email, { seenIds = [], maxAgeSeconds = CODE_MAX_AGE_SECONDS, broad = false, incremental = true } = {}) {
  if (incremental && !broad && email) {
    const storedId = await getStoredGmailHistoryId(email);
    if (storedId) {
      try {
        const update = await findHistoryMessages(token, storedId, seenIds);
        await setStoredGmailHistoryId(email, update.historyId);
        return { messages: update.messages, historyId: update.historyId, historyReset: false, source: 'history' };
      } catch (error) {
        if (error.message !== 'HISTORY_EXPIRED') throw error;
        await clearStoredGmailHistoryId(email);
      }
    }
    const historyReset = Boolean(storedId);
    let seededId = null;
    try {
      seededId = await getGmailHistoryId(token);
      await setStoredGmailHistoryId(email, seededId);
    } catch { /* Ordinary recent-mail search remains available. */ }
    const messages = await findMessages(token, null, seenIds, maxAgeSeconds, broad);
    return { messages, historyId: seededId, historyReset, source: 'messages' };
  }
  const messages = await findMessages(token, null, seenIds, maxAgeSeconds, broad);
  return { messages, historyId: email ? await getStoredGmailHistoryId(email) : null, historyReset: false, source: 'messages' };
}
