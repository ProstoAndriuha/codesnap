import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { firefox } from 'playwright-core';
import { validateFirefoxDist } from './package-firefox.js';

const extensionPath = resolve(process.env.FIREFOX_EXTENSION_PATH ?? 'dist-firefox');
validateFirefoxDist(extensionPath);

function getFreePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(err => (err ? reject(err) : resolvePort(port)));
    });
    server.on('error', reject);
  });
}

class FirefoxRdpClient {
  #socket;
  #buffer = Buffer.alloc(0);
  #queue = [];
  #waiters = [];

  constructor(socket) {
    this.#socket = socket;
    socket.on('data', chunk => {
      this.#buffer = Buffer.concat([this.#buffer, chunk]);
      this.#drain();
    });
  }

  #drain() {
    while (true) {
      const colon = this.#buffer.indexOf(':');
      if (colon < 0) return;
      const len = Number(this.#buffer.subarray(0, colon).toString('utf8'));
      if (!Number.isFinite(len) || this.#buffer.length < colon + 1 + len) return;
      const body = this.#buffer.subarray(colon + 1, colon + 1 + len).toString('utf8');
      this.#buffer = this.#buffer.subarray(colon + 1 + len);
      const packet = JSON.parse(body);
      if (this.#waiters.length) this.#waiters.shift()(packet);
      else this.#queue.push(packet);
    }
  }

  nextPacket(timeoutMs = 10_000) {
    if (this.#queue.length) return Promise.resolve(this.#queue.shift());
    return new Promise((resolvePacket, reject) => {
      const timer = setTimeout(() => reject(new Error('Firefox RDP packet timeout')), timeoutMs);
      this.#waiters.push(pkt => { clearTimeout(timer); resolvePacket(pkt); });
    });
  }

  async request(payload) {
    const raw = JSON.stringify(payload);
    const frame = `${Buffer.byteLength(raw, 'utf8')}:${raw}`;
    this.#socket.write(frame);
    while (true) {
      const pkt = await this.nextPacket();
      if (pkt.from === payload.to) return pkt;
    }
  }

  close() { this.#socket.destroy(); }
}

async function connectRdp(port, retries = 40) {
  for (let i = 0; i < retries; i++) {
    try {
      const socket = await new Promise((res, rej) => {
        const s = createConnection({ host: '127.0.0.1', port }, () => res(s));
        s.once('error', rej);
      });
      const client = new FirefoxRdpClient(socket);
      await client.nextPacket(); // initial root hello
      return client;
    } catch {
      await new Promise(r => setTimeout(r, 150));
    }
  }
  throw new Error(`Could not connect to Firefox RDP on port ${port}`);
}

const rdpPort = await getFreePort();
const profileDir = mkdtempSync(join(tmpdir(), 'codesnap-firefox-smoke-'));
let context;
let rdp;

try {
  context = await firefox.launchPersistentContext(profileDir, {
    ...(process.env.FIREFOX_EXECUTABLE ? { executablePath: process.env.FIREFOX_EXECUTABLE } : {}),
    headless: true,
    args: ['-start-debugger-server', String(rdpPort)],
    firefoxUserPrefs: {
      'devtools.debugger.remote-enabled': true,
      'devtools.debugger.prompt-connection': false,
      'devtools.chrome.enabled': true,
      'xpinstall.signatures.required': false,
      'extensions.webextensions.uuids': JSON.stringify({
        'codesnap-otp@fundingbotsecret.pp.ua': '11111111-2222-4333-8444-555555555555'
      })
    }
  });

  rdp = await connectRdp(rdpPort);
  const root = await rdp.request({ to: 'root', type: 'getRoot' });
  const installed = await rdp.request({
    to: root.addonsActor,
    type: 'installTemporaryAddon',
    addonPath: extensionPath
  });
  if (installed.error) {
    throw new Error(`Firefox temporary add-on install failed: ${installed.message || installed.error}`);
  }
  console.log('Firefox temporary add-on installed:', installed.addon?.id ?? installed);

  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));

  await page.route('https://example.com/', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>CodeSnap Firefox Smoke</title><body><label for="email-code">Email verification code</label><input id="email-code" maxlength="6"></body>'
  }));
  await page.goto('https://example.com/', { waitUntil: 'domcontentloaded' });
  await page.locator('#codesnap-inline-chip').waitFor({ state: 'attached', timeout: 10_000 });

  const popup = await context.newPage();
  const popupErrors = [];
  popup.on('pageerror', err => popupErrors.push(err.message));
  await popup.goto('moz-extension://11111111-2222-4333-8444-555555555555/src/popup.html', { waitUntil: 'domcontentloaded' });
  for (const width of [320, 366]) {
    await popup.setViewportSize({ width, height: 640 });
    const overflow = await popup.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    if (overflow) throw new Error(`Firefox popup horizontal overflow at ${width}px`);
  }
  if (pageErrors.length || popupErrors.length) {
    throw new Error(`Firefox smoke runtime errors: ${[...pageErrors, ...popupErrors].join('; ')}`);
  }
  console.log('Firefox MV3 smoke tests passed.');
} finally {
  rdp?.close();
  await context?.close().catch(() => {});
  rmSync(profileDir, { recursive: true, force: true });
}
