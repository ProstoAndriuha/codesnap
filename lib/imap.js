/**
 * Zero-dependency IMAP-over-TLS mailbox reader built on Node.js built-ins.
 *
 * `node:tls` / `node:net` are imported lazily inside `ImapClient#connect()` so
 * this module stays importable in browser bundles; only the socket transport
 * needs Node.js. Everything else (protocol parsing, MIME decoding, provider
 * presets) is plain JavaScript.
 */

export const IMAP_PROVIDERS = Object.freeze({
  gmail: Object.freeze({ host: 'imap.gmail.com', port: 993 }),
  yandex: Object.freeze({ host: 'imap.yandex.ru', port: 993 }),
  mailru: Object.freeze({ host: 'imap.mail.ru', port: 993 }),
  yahoo: Object.freeze({ host: 'imap.mail.yahoo.com', port: 993 }),
  icloud: Object.freeze({ host: 'imap.mail.me.com', port: 993 }),
  rambler: Object.freeze({ host: 'imap.rambler.ru', port: 993 })
});

export class ImapError extends Error {
  constructor(message, { status = 'BAD', response = '' } = {}) {
    super(message);
    this.name = 'ImapError';
    this.status = status;
    this.response = response;
  }
}

/**
 * Resolves a provider preset (`gmail`, `yandex`, `mailru`, `yahoo`, `icloud`,
 * `rambler`) and lets an explicit `host` / `port` override it.
 */
export function resolveImapServer(providerOrOptions, overrides = {}) {
  const options = typeof providerOrOptions === 'string'
    ? { ...overrides, provider: providerOrOptions }
    : { ...(providerOrOptions ?? {}), ...overrides };
  const providerKey = typeof options.provider === 'string' ? options.provider.toLowerCase() : '';
  const preset = IMAP_PROVIDERS[providerKey];
  const host = options.host ?? preset?.host;
  if (!host) {
    throw new Error(`Unknown IMAP provider "${options.provider ?? ''}"; pass a custom host instead`);
  }
  const port = Number(options.port ?? preset?.port ?? 993);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid IMAP port: ${options.port}`);
  }
  return { host, port };
}

function quote(value) {
  const text = String(value ?? '');
  if (/[\r\n]/.test(text)) throw new Error('IMAP command values must not contain CR or LF');
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function imapDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid IMAP search date: ${value}`);
  return `${String(date.getUTCDate()).padStart(2, '0')}-${MONTHS[date.getUTCMonth()]}-${date.getUTCFullYear()}`;
}

export function buildSearchCriteria(criteria = 'ALL') {
  if (typeof criteria === 'string') return criteria.trim() || 'ALL';
  const parts = [];
  if (criteria.all) parts.push('ALL');
  if (criteria.unseen) parts.push('UNSEEN');
  if (criteria.seen) parts.push('SEEN');
  if (criteria.recent) parts.push('RECENT');
  if (criteria.new) parts.push('NEW');
  if (criteria.since) parts.push(`SINCE ${imapDate(criteria.since)}`);
  if (criteria.before) parts.push(`BEFORE ${imapDate(criteria.before)}`);
  if (criteria.from) parts.push(`FROM ${quote(criteria.from)}`);
  if (criteria.subject) parts.push(`SUBJECT ${quote(criteria.subject)}`);
  if (criteria.text) parts.push(`TEXT ${quote(criteria.text)}`);
  return parts.length ? parts.join(' ') : 'ALL';
}

function segmentsToText(segments) {
  return segments.map(segment => segment.type === 'literal' ? segment.value.toString('utf8') : segment.value).join('');
}

/**
 * Tokenizes one logical IMAP response line. Literal payloads arrive as
 * separate segments and become plain string tokens, so a message body can
 * never be mistaken for protocol syntax.
 */
function tokenize(segments) {
  const tokens = [];
  for (const segment of segments) {
    if (segment.type === 'literal') {
      tokens.push({ type: 'string', value: segment.value.toString('utf8') });
      continue;
    }
    const text = segment.value;
    let index = 0;
    while (index < text.length) {
      const char = text[index];
      if (char === ' ' || char === '\t') {
        index++;
      } else if (char === '(' || char === ')') {
        tokens.push({ type: 'atom', value: char });
        index++;
      } else if (char === '"') {
        let value = '';
        index++;
        while (index < text.length && text[index] !== '"') {
          if (text[index] === '\\' && index + 1 < text.length) {
            value += text[index + 1];
            index += 2;
          } else {
            value += text[index++];
          }
        }
        index++;
        tokens.push({ type: 'string', value });
      } else {
        let value = '';
        while (index < text.length && !/[\s()]/.test(text[index])) {
          if (text[index] === '[') {
            const start = index;
            let depth = 0;
            for (; index < text.length; index++) {
              if (text[index] === '[') depth++;
              else if (text[index] === ']') {
                depth--;
                if (depth === 0) {
                  index++;
                  break;
                }
              }
            }
            value += text.slice(start, index);
          } else {
            value += text[index++];
          }
        }
        if (value) tokens.push({ type: 'atom', value });
      }
    }
  }
  return tokens;
}

function parseFetchResponse(segments) {
  const tokens = tokenize(segments);
  if (tokens[0]?.value !== '*' || String(tokens[2]?.value).toUpperCase() !== 'FETCH') return null;
  const seq = Number(tokens[1]?.value);
  const attributes = {};
  let index = 3;
  if (tokens[index]?.value !== '(') return null;
  index++;
  while (index < tokens.length && tokens[index].value !== ')') {
    const key = String(tokens[index].value).toUpperCase();
    index++;
    if (index >= tokens.length) break;
    if (tokens[index].value === '(') {
      let depth = 0;
      const items = [];
      for (; index < tokens.length; index++) {
        const value = tokens[index].value;
        if (value === '(') {
          depth++;
          if (depth === 1) continue;
        } else if (value === ')') {
          depth--;
          if (depth === 0) {
            index++;
            break;
          }
        }
        items.push(value);
      }
      attributes[key] = items;
    } else {
      attributes[key] = tokens[index].value;
      index++;
    }
  }
  return { seq, attributes };
}

function normalizeSequenceSet(ids) {
  if (Array.isArray(ids)) return ids.length ? ids.join(',') : '1:*';
  return String(ids ?? '1:*');
}

export class ImapClient {
  constructor({ host, port = 993, secure = true, tlsOptions = {}, timeout = 20000 } = {}) {
    this.host = host;
    this.port = port;
    this.secure = secure;
    this.tlsOptions = tlsOptions;
    this.timeout = timeout;
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.waiters = [];
    this.tagCounter = 0;
    this.closed = false;
    this.error = null;
  }

  async connect() {
    if (this.socket) return this;
    const net = await import('node:net');
    const options = { host: this.host, port: this.port };
    if (this.secure) {
      const tls = await import('node:tls');
      if (!net.isIP(this.host)) options.servername = this.host;
      Object.assign(options, this.tlsOptions);
      this.socket = tls.connect(options);
    } else {
      this.socket = net.connect(options);
    }

    this.socket.on('data', chunk => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.#drainWaiters();
    });
    this.socket.on('error', error => {
      this.error = error;
      this.#drainWaiters();
    });
    this.socket.on('close', () => {
      this.closed = true;
      this.#drainWaiters();
    });
    this.socket.on('timeout', () => {
      this.socket?.destroy(new ImapError('IMAP connection timed out', { status: 'TIMEOUT' }));
    });
    this.socket.setTimeout(this.timeout);

    await new Promise((resolve, reject) => {
      const event = this.secure ? 'secureConnect' : 'connect';
      this.socket.once(event, resolve);
      this.socket.once('error', reject);
    });

    const greeting = segmentsToText(await this.#readLine());
    if (!/^\* (OK|PREAUTH)/i.test(greeting)) {
      throw new ImapError(`Unexpected IMAP greeting: ${greeting}`, { response: greeting });
    }
    return this;
  }

  async login(user, password) {
    await this.#command(`LOGIN ${quote(user)} ${quote(password)}`);
  }

  async select(mailbox = 'INBOX') {
    const responses = await this.#command(`SELECT ${quote(mailbox)}`);
    const result = { exists: 0, unseen: null, uidValidity: null };
    for (const segments of responses) {
      const line = segmentsToText(segments);
      const exists = /^\* (\d+) EXISTS/i.exec(line);
      if (exists) result.exists = Number(exists[1]);
      const unseen = /^\* OK \[UNSEEN (\d+)\]/i.exec(line);
      if (unseen) result.unseen = Number(unseen[1]);
      const uidValidity = /^\* OK \[UIDVALIDITY (\d+)\]/i.exec(line);
      if (uidValidity) result.uidValidity = Number(uidValidity[1]);
    }
    return result;
  }

  async search(criteria = 'ALL') {
    const responses = await this.#command(`SEARCH ${buildSearchCriteria(criteria)}`);
    const ids = [];
    for (const segments of responses) {
      const line = segmentsToText(segments).trim();
      const match = /^\* SEARCH(?: (.*))?$/i.exec(line);
      if (match?.[1]) ids.push(...match[1].trim().split(/\s+/).map(Number).filter(Number.isFinite));
    }
    return ids;
  }

  async fetch(ids, { headers = true, body = false, peek = true } = {}) {
    const set = normalizeSequenceSet(ids);
    const items = ['UID'];
    if (body) {
      items.push(peek ? 'BODY.PEEK[]' : 'BODY[]');
    } else if (headers) {
      items.push(`BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE MESSAGE-ID)]`);
    } else {
      items.push('BODY.PEEK[TEXT]');
    }
    const responses = await this.#command(`FETCH ${set} (${items.join(' ')})`);
    const messages = new Map();
    for (const segments of responses) {
      const parsed = parseFetchResponse(segments);
      if (!parsed) continue;
      const message = messages.get(parsed.seq) ?? { id: parsed.seq, uid: undefined };
      for (const [key, value] of Object.entries(parsed.attributes)) {
        if (key === 'UID') message.uid = Number(value);
        else if (key === 'BODY[]' || key === 'RFC822') message.raw = value;
        else if (key === 'BODY[TEXT]') message.text = value;
        else if (key.startsWith('BODY[HEADER')) message.headerText = value;
      }
      messages.set(parsed.seq, message);
    }
    return [...messages.values()];
  }

  async logout() {
    if (!this.socket) return;
    try {
      await this.#command('LOGOUT');
    } catch {
      // The server is allowed to close the socket right after "* BYE".
    } finally {
      this.close();
    }
  }

  close() {
    if (this.socket) this.socket.destroy();
    this.socket = null;
  }

  #drainWaiters() {
    const waiters = this.waiters;
    this.waiters = [];
    for (const waiter of waiters) waiter();
  }

  #waitForData() {
    if (this.buffer.length || this.closed || this.error) return Promise.resolve();
    return new Promise(resolve => this.waiters.push(resolve));
  }

  #tryReadLine() {
    const segments = [];
    let position = 0;
    while (true) {
      const crlf = this.buffer.indexOf('\r\n', position);
      if (crlf === -1) return null;
      const text = this.buffer.toString('utf8', position, crlf);
      const literal = /\{(\d+)\}$/.exec(text);
      if (literal) {
        const size = Number(literal[1]);
        const literalStart = crlf + 2;
        if (this.buffer.length < literalStart + size) return null;
        const before = text.slice(0, literal.index);
        if (before) segments.push({ type: 'text', value: before });
        segments.push({ type: 'literal', value: this.buffer.subarray(literalStart, literalStart + size) });
        position = literalStart + size;
      } else {
        segments.push({ type: 'text', value: text });
        this.buffer = this.buffer.subarray(crlf + 2);
        return segments;
      }
    }
  }

  async #readLine() {
    while (true) {
      const line = this.#tryReadLine();
      if (line) return line;
      if (this.error) throw this.error;
      if (this.closed) throw new ImapError('IMAP connection closed unexpectedly', { status: 'CLOSED' });
      await this.#waitForData();
    }
  }

  async #command(command) {
    if (!this.socket) throw new ImapError('IMAP client is not connected', { status: 'CLOSED' });
    const tag = `A${++this.tagCounter}`;
    this.socket.write(`${tag} ${command}\r\n`);
    const responses = [];
    while (true) {
      const segments = await this.#readLine();
      const line = segmentsToText(segments);
      if (segments[0]?.type === 'text' && segments[0].value.startsWith(`${tag} `)) {
        const match = /^A\d+ (OK|NO|BAD)\b(.*)$/i.exec(line);
        const status = match?.[1]?.toUpperCase() ?? 'BAD';
        if (status !== 'OK') {
          throw new ImapError(`IMAP ${command.split(' ')[0]} failed: ${line}`, { status, response: line });
        }
        return responses;
      }
      if (!line.startsWith('+')) responses.push(segments);
    }
  }
}

export function parseHeaders(rawHeaders) {
  const headers = {};
  let current = null;
  for (const line of String(rawHeaders ?? '').replace(/\r\n/g, '\n').split('\n')) {
    if (/^[ \t]/.test(line) && current) {
      headers[current] += ` ${line.trim()}`;
      continue;
    }
    const separator = line.indexOf(':');
    if (separator <= 0) {
      current = null;
      continue;
    }
    current = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    headers[current] = headers[current] ? `${headers[current]} ${value}` : value;
  }
  return headers;
}

function decodeBytes(bytes, charset = 'utf-8') {
  const label = String(charset || 'utf-8').toLowerCase().replace(/^"|"$/g, '');
  if (label.includes('utf-8') || label.includes('utf8') || label === 'us-ascii' || label === 'ascii') {
    return bytes.toString('utf8');
  }
  if (label.includes('iso-8859-1') || label.includes('latin1') || label.includes('windows-1252')) {
    return bytes.toString('latin1');
  }
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return bytes.toString('utf8');
  }
}

export function decodeMimeHeader(value) {
  return String(value ?? '').replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (original, charset, encoding, data) => {
    try {
      if (encoding.toLowerCase() === 'b') {
        return decodeBytes(Buffer.from(data, 'base64'), charset);
      }
      const bytes = [];
      const text = data.replace(/_/g, ' ');
      for (let index = 0; index < text.length; index++) {
        if (text[index] === '=' && /^[0-9a-f]{2}$/i.test(text.slice(index + 1, index + 3))) {
          bytes.push(parseInt(text.slice(index + 1, index + 3), 16));
          index += 2;
        } else {
          bytes.push(text.charCodeAt(index) & 0xff);
        }
      }
      return decodeBytes(Buffer.from(bytes), charset);
    } catch {
      return original;
    }
  });
}

function decodeQuotedPrintable(body) {
  const text = String(body).replace(/=\r?\n/g, '');
  const bytes = [];
  for (let index = 0; index < text.length; index++) {
    if (text[index] === '=' && /^[0-9a-f]{2}$/i.test(text.slice(index + 1, index + 3))) {
      bytes.push(parseInt(text.slice(index + 1, index + 3), 16));
      index += 2;
    } else {
      bytes.push(text.charCodeAt(index) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

function decodeTransfer(body, encoding) {
  const transfer = String(encoding ?? '').trim().toLowerCase();
  if (transfer === 'base64') return Buffer.from(String(body).replace(/[^\w+/=]/g, ''), 'base64');
  if (transfer === 'quoted-printable') return decodeQuotedPrintable(body);
  return Buffer.from(String(body), 'utf8');
}

function parameterValue(headerValue, name) {
  const match = new RegExp(`;\\s*${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i').exec(String(headerValue ?? ''));
  return match ? (match[1] ?? match[2]) : null;
}

function splitMultipart(body, boundary) {
  const marker = `--${boundary}`;
  const parts = [];
  let current = null;
  for (const line of String(body).split(/\r?\n/)) {
    if (line.startsWith(marker)) {
      if (current) parts.push(current.join('\r\n'));
      current = line.trim() === `${marker}--` ? null : [];
    } else if (current) {
      current.push(line);
    }
  }
  if (current && current.length) parts.push(current.join('\r\n'));
  return parts;
}

function collectMimePart(headers, body, result, depth = 0) {
  if (depth > 10) return;
  const contentType = headers['content-type'] ?? 'text/plain';
  const mime = contentType.split(';')[0].trim().toLowerCase();
  const charset = parameterValue(contentType, 'charset') ?? 'utf-8';
  const boundary = parameterValue(contentType, 'boundary');

  if (mime.startsWith('multipart/') && boundary) {
    for (const part of splitMultipart(body, boundary)) {
      const separator = /\r?\n\r?\n/.exec(part);
      const partHeaders = parseHeaders(separator ? part.slice(0, separator.index) : part);
      const partBody = separator ? part.slice(separator.index + separator[0].length) : '';
      collectMimePart(partHeaders, partBody, result, depth + 1);
    }
    return;
  }

  const bytes = decodeTransfer(body, headers['content-transfer-encoding']);
  if (mime === 'text/html') {
    result.html += decodeBytes(bytes, charset);
  } else if (mime === 'text/plain') {
    result.text += decodeBytes(bytes, charset);
  } else {
    const disposition = headers['content-disposition'] ?? '';
    const filename = parameterValue(disposition, 'filename')
      ?? parameterValue(contentType, 'name')
      ?? null;
    result.attachments.push({
      contentType: mime,
      filename: filename ? decodeMimeHeader(filename) : null,
      size: bytes.length
    });
  }
}

/**
 * Minimal zero-dependency RFC 5322 / MIME parser: headers, text and HTML
 * bodies (including multipart, base64 and quoted-printable) plus attachment
 * metadata. Enough to feed `extractVerification()` straight from raw `.eml`.
 */
export function parseRfc822Message(raw) {
  const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw ?? '');
  const separator = /\r?\n\r?\n/.exec(text);
  const headers = parseHeaders(separator ? text.slice(0, separator.index) : text);
  const body = separator ? text.slice(separator.index + separator[0].length) : '';
  const result = {
    headers,
    from: decodeMimeHeader(headers.from ?? ''),
    to: decodeMimeHeader(headers.to ?? ''),
    subject: decodeMimeHeader(headers.subject ?? ''),
    date: headers.date ?? '',
    messageId: headers['message-id'] ?? '',
    text: '',
    html: '',
    attachments: []
  };
  collectMimePart(headers, body, result);
  if (!result.text && !result.html && body) result.text = body;
  return result;
}

/**
 * High-level helper: connect, authenticate with an App Password, select a
 * mailbox, search, fetch full RFC 5322 messages and parse them.
 */
export async function readImapMailbox(options = {}) {
  const {
    email,
    password,
    provider,
    host,
    port,
    secure = true,
    tlsOptions,
    timeout,
    mailbox = 'INBOX',
    search = 'ALL',
    limit = 10,
    markSeen = false
  } = options;
  if (!email || password == null) throw new Error('readImapMailbox requires email and password');
  const server = resolveImapServer({ provider, host, port });
  const client = new ImapClient({ ...server, secure, tlsOptions, timeout });
  try {
    await client.connect();
  } catch (error) {
    client.close();
    throw error;
  }
  try {
    await client.login(email, password);
    const selected = await client.select(mailbox);
    const ids = await client.search(search);
    const wanted = ids.slice(-Math.max(1, Number(limit) || 10));
    const fetched = wanted.length
      ? await client.fetch(wanted, { body: true, peek: !markSeen })
      : [];
    const messages = fetched.map(item => {
      const parsed = parseRfc822Message(item.raw ?? '');
      return {
        id: item.id,
        uid: item.uid,
        from: parsed.from,
        subject: parsed.subject,
        date: parsed.date,
        text: parsed.text,
        html: parsed.html,
        headers: parsed.headers,
        attachments: parsed.attachments,
        raw: item.raw ?? ''
      };
    });
    return { server, mailbox, exists: selected.exists, messages };
  } finally {
    await client.logout();
  }
}
