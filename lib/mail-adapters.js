/**
 * Zero-dependency REST adapters for local Mailpit and MailHog servers.
 *
 * Uses the native `fetch` available in Node.js 20+ and normalizes both APIs
 * into the shared `EmailMessage` shape consumed by `extractVerification()`.
 */

const DEFAULT_BASE_URL = 'http://localhost:8025';
const DEFAULT_LIMIT = 20;

function normalizeBaseUrl(baseUrl) {
  return String(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

function normalizeLimit(limit) {
  const value = Math.trunc(Number(limit));
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_LIMIT;
}

function headerValue(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const key = Object.keys(headers).find(candidate => candidate.toLowerCase() === name.toLowerCase());
  if (!key) return '';
  const value = headers[key];
  const first = Array.isArray(value) ? value[0] : value;
  return first == null ? '' : String(first);
}

function extractEmail(value) {
  const text = String(value ?? '').trim().toLowerCase();
  const angled = /<([^<>]+)>/.exec(text);
  return (angled ? angled[1] : text).trim();
}

function normalizeRecipientFilter(to) {
  if (to == null) return [];
  return (Array.isArray(to) ? to : [to]).map(extractEmail).filter(Boolean);
}

function matchesRecipient(addresses, to) {
  const wanted = normalizeRecipientFilter(to);
  if (!wanted.length) return true;
  const present = addresses.map(extractEmail).filter(Boolean);
  return wanted.some(address => present.includes(address));
}

function mailpitAddress(address) {
  if (!address) return '';
  if (typeof address === 'string') return address.trim();
  const email = address.Address ?? address.address ?? '';
  const name = address.Name ?? address.name ?? '';
  if (!email) return '';
  return name ? `${name} <${email}>` : String(email);
}

function mailHogAddress(address) {
  if (!address) return '';
  const mailbox = address.Mailbox ?? address.mailbox ?? '';
  const domain = address.Domain ?? address.domain ?? '';
  return mailbox && domain ? `${mailbox}@${domain}` : '';
}

function parseTimestamp(...values) {
  for (const value of values) {
    const parsed = Date.parse(value ?? '');
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

async function fetchJson(url, label) {
  let response;
  try {
    response = await fetch(url);
  } catch (error) {
    throw new Error(`${label} is unreachable at ${url}: ${error?.message ?? error}`, { cause: error });
  }
  if (!response || !response.ok) {
    throw new Error(`${label} request failed at ${url}: HTTP ${response?.status ?? 'unknown'}`);
  }
  try {
    return await response.json();
  } catch (error) {
    throw new Error(`${label} returned invalid JSON at ${url}: ${error?.message ?? error}`, { cause: error });
  }
}

/**
 * Reads recent messages from a Mailpit server (`/api/v1/messages`) and
 * normalizes them into `EmailMessage` objects (newest first, server order).
 *
 * @param {{ baseUrl?: string, to?: string | string[], limit?: number }} [options]
 * @returns {Promise<Array<{ id?: string, from?: string, replyTo?: string, subject?: string, body?: string, html?: string, timestamp?: number }>>}
 */
export async function fetchMailpitMessages({ baseUrl, to, limit } = {}) {
  const server = normalizeBaseUrl(baseUrl);
  const list = await fetchJson(`${server}/api/v1/messages?limit=${normalizeLimit(limit)}`, 'Mailpit');
  const summaries = Array.isArray(list?.messages) ? list.messages : [];
  const messages = [];
  for (const summary of summaries) {
    const recipients = Array.isArray(summary?.To) ? summary.To.map(mailpitAddress) : [];
    if (!matchesRecipient(recipients, to)) continue;
    const id = summary?.ID;
    if (id == null) continue;
    const full = await fetchJson(`${server}/api/v1/message/${encodeURIComponent(id)}`, 'Mailpit');
    const message = {
      id: String(full?.ID ?? id),
      from: mailpitAddress(full?.From) || mailpitAddress(summary?.From),
      subject: String(full?.Subject ?? summary?.Subject ?? ''),
      body: typeof full?.Text === 'string' ? full.Text : '',
      html: typeof full?.HTML === 'string' ? full.HTML : ''
    };
    const replyTo = mailpitAddress(full?.ReplyTo?.[0]);
    if (replyTo) message.replyTo = replyTo;
    const timestamp = parseTimestamp(full?.Date, summary?.Created);
    if (timestamp !== undefined) message.timestamp = timestamp;
    messages.push(message);
  }
  return messages;
}

function collectMailHogBodies(part, result, depth = 0) {
  if (!part || depth > 10) return;
  const contentType = headerValue(part.Headers, 'Content-Type').toLowerCase();
  if (contentType.startsWith('multipart/')) {
    const parts = part?.MIME?.Parts;
    if (Array.isArray(parts)) for (const child of parts) collectMailHogBodies(child, result, depth + 1);
    return;
  }
  const body = typeof part.Body === 'string' ? part.Body : '';
  if (!body) return;
  if (contentType.startsWith('text/html')) result.html += body;
  else if (contentType.startsWith('text/plain') || !contentType) result.text += body;
}

function mailHogBodies(item) {
  const content = item?.Content ?? {};
  const result = { text: '', html: '' };
  collectMailHogBodies(content, result);
  if (!result.text && !result.html && typeof content.Body === 'string') result.text = content.Body;
  return result;
}

/**
 * Reads recent messages from a MailHog server (`/api/v2/messages`) and
 * normalizes them into `EmailMessage` objects (newest first, server order).
 *
 * @param {{ baseUrl?: string, to?: string | string[], limit?: number }} [options]
 * @returns {Promise<Array<{ id?: string, from?: string, replyTo?: string, subject?: string, body?: string, html?: string, timestamp?: number }>>}
 */
export async function fetchMailHogMessages({ baseUrl, to, limit } = {}) {
  const server = normalizeBaseUrl(baseUrl);
  const data = await fetchJson(`${server}/api/v2/messages?limit=${normalizeLimit(limit)}`, 'MailHog');
  const items = Array.isArray(data?.items) ? data.items : [];
  const messages = [];
  for (const item of items) {
    const headers = item?.Content?.Headers ?? {};
    const recipients = [
      ...(Array.isArray(item?.To) ? item.To.map(mailHogAddress) : []),
      ...String(headerValue(headers, 'To')).split(',').map(value => value.trim())
    ];
    if (!matchesRecipient(recipients, to)) continue;
    const bodies = mailHogBodies(item);
    const message = {
      id: String(item?.ID ?? ''),
      from: headerValue(headers, 'From') || mailHogAddress(item?.From),
      subject: headerValue(headers, 'Subject'),
      body: bodies.text,
      html: bodies.html
    };
    const replyTo = headerValue(headers, 'Reply-To');
    if (replyTo) message.replyTo = replyTo;
    const timestamp = parseTimestamp(item?.Created, headerValue(headers, 'Date'));
    if (timestamp !== undefined) message.timestamp = timestamp;
    messages.push(message);
  }
  return messages;
}
