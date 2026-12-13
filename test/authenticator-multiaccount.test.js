import { evaluateContent, inlineChip, importBackground } from './content-harness.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import {
  extractAccountEmail,
  parseTotpInput,
  addTotpAccount,
  updateTotpAccount,
  refreshTotpSiteHints,
  generateTotpCode,
  getTotpCandidatesForSite,
  listAllTotpCodes,
  importTotpPayload,
  exportTotpVault,
  exportTotpAccountUri
} from '../src/totp.js';

function makeChromeStorageMock(initialLocal = {}, initialSession = {}) {
  const local = { ...initialLocal };
  const session = { ...initialSession };
  return {
    localData: local,
    sessionData: session,
    storage: {
      local: {
        get: async keys => {
          if (typeof keys === 'string') return { [keys]: local[keys] };
          if (Array.isArray(keys)) return Object.fromEntries(keys.map(k => [k, local[k]]));
          return { ...local };
        },
        set: async obj => Object.assign(local, obj)
      },
      session: {
        get: async keys => {
          if (typeof keys === 'string') return { [keys]: session[keys] };
          if (Array.isArray(keys)) return Object.fromEntries(keys.map(k => [k, session[k]]));
          return { ...session };
        },
        set: async obj => Object.assign(session, obj)
      }
    }
  };
}

function setupBasicChromeEnv(mockStorage) {
  const prior = {
    chrome: globalThis.chrome,
    fetch: globalThis.fetch,
    setInterval: globalThis.setInterval
  };
  globalThis.chrome = {
    storage: {
      ...mockStorage.storage,
      onChanged: { addListener() {} }
    },
    identity: { getAuthToken: async () => ({ token: 'tok' }), removeCachedAuthToken: async () => {} },
    tabs: {
      get: async () => null,
      create: async () => ({}),
      sendMessage: async () => null,
      onRemoved: { addListener() {} },
      onUpdated: { addListener() {} }
    },
    contextMenus: { removeAll: async () => {}, create: () => {} },
    alarms: { create: () => {} },
    offscreen: { createDocument: async () => {} },
    runtime: {
      id: 'ongiekgidmkffdhgmjmlnjjgoggojoak',
      getURL: path => `chrome-extension://ongiekgidmkffdhgmjmlnjjgoggojoak/${path.replace(/^\/+/, '')}`,
      getContexts: async () => [],
      onMessage: { addListener() {} },
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} }
    }
  };
  return () => Object.assign(globalThis, prior);
}

const SAMPLE_SECRETS = {
  okx1: 'JBSWY3DPEHPK3PXP',
  okx2: 'KRSXG5CTMVRXEZLU',
  kcex: 'MFRGGZDFMZTWQ2LK',
  czrex: 'NBSWY3DPEB3W64TMMQ======'.replace(/=+$/, ''),
  onebullex: 'GEZDGNBVGY3TQOJQ'
};

test('extractAccountEmail parses exchange label formats accurately', () => {
  assert.equal(extractAccountEmail('OKEx.com--tomaandreioff@gmail.com'), 'tomaandreioff@gmail.com');
  assert.equal(extractAccountEmail('tomaandreiw@gmail.com-CZR'), 'tomaandreiw@gmail.com');
  assert.equal(extractAccountEmail('ined/kcex'), null);
  assert.equal(extractAccountEmail('tomaandreiw@gmail.com'), 'tomaandreiw@gmail.com');
  assert.equal(extractAccountEmail('Alice <USER.Name+1@Sub.Example.COM>', 'Okex'), 'user.name+1@sub.example.com');
});

test('importTotpPayload imports Authenticator .txt/.json, .2fas, Aegis, Bitwarden, CSV and exports cleanly', async () => {
  const mockStorage = makeChromeStorageMock();
  const restore = setupBasicChromeEnv(mockStorage);
  try {
    // 1) Authenticator.cc .txt multi-line otpauth:// import
    const txtPayload = [
      `otpauth://totp/Okex:OKEx.com--tomaandreioff@gmail.com?secret=${SAMPLE_SECRETS.okx1}&issuer=Okex`,
      `otpauth://totp/Okex:OKEx.com--tomaandreiw@gmail.com?secret=${SAMPLE_SECRETS.okx2}&issuer=Okex`,
      `otpauth://totp/kcex:ined/kcex?secret=${SAMPLE_SECRETS.kcex}&issuer=kcex`,
      `otpauth://totp/czrex:tomaandreiw@gmail.com-CZR?secret=${SAMPLE_SECRETS.czrex}&issuer=czrex`,
      `otpauth://totp/onebullex:tomaandreiw@gmail.com?secret=${SAMPLE_SECRETS.onebullex}&issuer=onebullex`
    ].join('\n');

    const firstImport = await importTotpPayload(txtPayload, {}, 1_700_000_000_000);
    assert.deepEqual(firstImport, { ok: true, imported: 5, updated: 0, skipped: 0, total: 5 });

    // Re-importing same accounts deduplicates cleanly
    const reImport = await importTotpPayload(txtPayload, {}, 1_700_000_000_000);
    assert.deepEqual(reImport, { ok: true, imported: 0, updated: 5, skipped: 0, total: 5 });

    const hints = mockStorage.localData.totpSiteHints ?? [];
    const okx1Hint = hints.find(h => h.accountEmail === 'tomaandreioff@gmail.com');
    const kcexHint = hints.find(h => h.issuer === 'kcex');
    const onebullHint = hints.find(h => h.issuer === 'onebullex');
    assert.ok(okx1Hint.matchDomains.includes('okx.com'));
    assert.equal(kcexHint.accountEmail, null);
    assert.ok(kcexHint.matchDomains.includes('kcex.com'));
    assert.ok(onebullHint.matchDomains.includes('onebullex.com'));
    assert.equal(onebullHint.accountEmail, 'tomaandreiw@gmail.com');

    // Export TXT and JSON round-trip into an empty storage
    const exportedTxt = await exportTotpVault('txt');
    const exportedJson = await exportTotpVault('json');
    assert.equal(exportedTxt.split(/\r?\n/).length, 5);
    assert.match(exportedJson, /"format": "codesnap-totp"/);

    mockStorage.localData.totpVault = null;
    mockStorage.localData.totpSiteHints = [];
    const roundTrip = await importTotpPayload(exportedJson);
    assert.deepEqual(roundTrip, { ok: true, imported: 5, updated: 0, skipped: 0, total: 5 });

    // updateTotpAccount edits account label & refreshes accountEmail
    const targetHint = mockStorage.localData.totpSiteHints.find(h => h.issuer === 'kcex');
    const updated = await updateTotpAccount(targetHint.id, { account: 'trader@kcex.com' });
    assert.equal(updated.account.account, 'trader@kcex.com');
    assert.equal(updated.account.accountEmail, 'trader@kcex.com');

    // 2) Encrypted Authenticator.cc JSON rejects cleanly
    await assert.rejects(
      () => importTotpPayload(JSON.stringify({ id1: { encrypted: true, issuer: 'OKX', secret: 'cipher' } })),
      /TOTP_IMPORT_ENCRYPTED_JSON/
    );

    // 3) Unencrypted Authenticator.cc JSON map import
    mockStorage.localData.totpVault = null;
    mockStorage.localData.totpSiteHints = [];
    const authJson = JSON.stringify({
      entryA: { issuer: 'GitHub', account: 'dev@example.com', secret: SAMPLE_SECRETS.okx1, type: 'totp', digits: 6, period: 30 }
    });
    assert.equal((await importTotpPayload(authJson)).imported, 1);

    // 4) .2fas import
    const twoFasJson = JSON.stringify({
      services: [
        { name: 'Bybit', secret: SAMPLE_SECRETS.okx2, otp: { account: 'bybit@example.com', issuer: 'Bybit', digits: 6, period: 30, algorithm: 'SHA1', tokenType: 'TOTP' } }
      ]
    });
    assert.equal((await importTotpPayload(twoFasJson)).imported, 1);

    // 5) Aegis JSON import
    const aegisJson = JSON.stringify({
      db: {
        entries: [
          { type: 'totp', name: 'sec@example.com', issuer: 'Kraken', info: { secret: SAMPLE_SECRETS.kcex, algo: 'SHA1', digits: 6, period: 30 } }
        ]
      }
    });
    assert.equal((await importTotpPayload(aegisJson)).imported, 1);

    // 6) Bitwarden JSON import
    const bitwardenJson = JSON.stringify({
      items: [
        { name: 'BingX', login: { username: 'bw@example.com', uris: [{ uri: 'https://bingx.com/login' }], totp: SAMPLE_SECRETS.onebullex } }
      ]
    });
    assert.equal((await importTotpPayload(bitwardenJson)).imported, 1);

    // 7) CSV import
    const csvPayload = `Gate.io,csv@example.com,${SAMPLE_SECRETS.czrex}`;
    assert.equal((await importTotpPayload(csvPayload)).imported, 1);

    const listed = await listAllTotpCodes('https://bingx.com');
    assert.equal(listed.count, 5);
    assert.equal(listed.items[0].issuer, 'BingX');
    assert.equal(listed.items[0].isCurrentSite, true);
  } finally {
    restore();
  }
});

async function importedEntries(payload) {
  await importTotpPayload(payload);
  return JSON.parse(await exportTotpVault('json')).entries;
}

test('importTotpPayload imports Ente Auth plaintext exports and skips trashed codes', async () => {
  const mockStorage = makeChromeStorageMock();
  const restore = setupBasicChromeEnv(mockStorage);
  try {
    const display = value => encodeURIComponent(JSON.stringify(value));
    const entePayload = [
      `otpauth://totp/GitHub:dev%40example.com?secret=${SAMPLE_SECRETS.okx1}&issuer=GitHub&algorithm=sha1&digits=6&period=30&codeDisplay=${display({ pinned: true, trashed: false, tags: ['Work'], note: 'a, b & c' })}`,
      `otpauth://totp/Kraken:old%40example.com?secret=${SAMPLE_SECRETS.okx2}&issuer=Kraken&algorithm=sha1&digits=6&period=30&codeDisplay=${display({ pinned: false, trashed: true, tags: [] })}`,
      `otpauth://totp/Proton:me%40example.com?secret=${SAMPLE_SECRETS.kcex}&issuer=Proton&algorithm=sha256&digits=8&period=30`,
      `otpauth://hotp/Counter:me%40example.com?secret=${SAMPLE_SECRETS.czrex}&issuer=Counter&counter=3`
    ].join('\n');

    const entries = await importedEntries(entePayload);
    assert.deepEqual(entries.map(e => e.issuer), ['GitHub', 'Proton']);
    assert.equal(entries[0].account, 'dev@example.com');
    assert.equal(entries[1].algorithm, 'SHA256');
    assert.equal(entries[1].digits, 8);
  } finally {
    restore();
  }
});

test('importTotpPayload reads only the TOTP column of KeePassXC CSV exports', async () => {
  const mockStorage = makeChromeStorageMock();
  const restore = setupBasicChromeEnv(mockStorage);
  try {
    // The Password column holds Base32-looking values; they must never become secrets.
    const keepassCsv = [
      '"Group","Title","Username","Password","URL","Notes","TOTP","Icon","Last Modified","Created"',
      `"Root/Work","GitHub","dev@example.com","${SAMPLE_SECRETS.czrex}","https://github.com/login","line one`,
      `line two, with ""quotes""","otpauth://totp/GitHub:dev@example.com?secret=${SAMPLE_SECRETS.okx1}&period=30&digits=6&issuer=GitHub","0","2026-01-01T00:00:00Z","2026-01-01T00:00:00Z"`,
      `"Root","No 2FA","bob","${SAMPLE_SECRETS.onebullex}","https://example.com","","","0","",""`,
      `"Root","Bare secret","carol@example.com","hunter2","https://www.kraken.com","","${SAMPLE_SECRETS.kcex}","0","",""`
    ].join('\r\n');

    const entries = await importedEntries(keepassCsv);
    assert.equal(entries.length, 2);
    assert.deepEqual(
      entries.map(({ issuer, account, secret }) => ({ issuer, account, secret })),
      [
        { issuer: 'GitHub', account: 'dev@example.com', secret: SAMPLE_SECRETS.okx1 },
        { issuer: 'Bare secret', account: 'carol@example.com', secret: SAMPLE_SECRETS.kcex }
      ]
    );
    assert.equal(entries[1].domain, 'kraken.com');
    assert.ok(!entries.some(e => e.secret === SAMPLE_SECRETS.czrex || e.secret === SAMPLE_SECRETS.onebullex));

    // A CSV export with a TOTP column but no codes reports an empty import.
    await assert.rejects(
      () => importTotpPayload('"Group","Title","Username","Password","URL","Notes","TOTP"\n"Root","Site","u","p","","",""'),
      /TOTP_IMPORT_EMPTY/
    );
  } finally {
    restore();
  }
});

test('importTotpPayload imports KeePassXC XML exports and ignores entry history', async () => {
  const mockStorage = makeChromeStorageMock();
  const restore = setupBasicChromeEnv(mockStorage);
  try {
    const field = (key, value, attrs = '') => `<String><Key>${key}</Key><Value${attrs}>${value}</Value></String>`;
    const keepassXml = `<?xml version="1.0" encoding="utf-8" standalone="yes"?>
<KeePassFile>
  <Root>
    <Group>
      <Name>Root</Name>
      <Entry>
        <UUID>AAAAAAAAAAAAAAAAAAAAAA==</UUID>
        ${field('Title', 'AT&amp;T')}
        ${field('UserName', 'dev@example.com')}
        ${field('Password', SAMPLE_SECRETS.czrex, ' ProtectInMemory="True"')}
        ${field('URL', 'https://www.att.com/my')}
        ${field('otp', `otpauth://totp/ATT:dev%40example.com?secret=${SAMPLE_SECRETS.okx1}&amp;period=30&amp;digits=6&amp;issuer=ATT`, ' ProtectInMemory="True"')}
        <History>
          <Entry>
            ${field('Title', 'AT&amp;T (old)')}
            ${field('otp', `otpauth://totp/ATT:old?secret=${SAMPLE_SECRETS.onebullex}&amp;issuer=ATT`)}
          </Entry>
        </History>
      </Entry>
      <Entry>
        ${field('Title', 'No 2FA')}
        ${field('UserName', 'bob')}
        ${field('Password', SAMPLE_SECRETS.okx2)}
        <String><Key>Notes</Key><Value/></String>
      </Entry>
    </Group>
  </Root>
</KeePassFile>`;

    const entries = await importedEntries(keepassXml);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].issuer, 'ATT');
    assert.equal(entries[0].account, 'dev@example.com');
    assert.equal(entries[0].secret, SAMPLE_SECRETS.okx1);
    assert.equal(entries[0].digits, 6);

    await assert.rejects(
      () => importTotpPayload('<?xml version="1.0"?><KeePassFile><Root><Group><Entry></Entry></Group></Root></KeePassFile>'),
      /TOTP_IMPORT_EMPTY/
    );
  } finally {
    restore();
  }
});

const totpFields = entries => entries.map(({ issuer, account, secret, algorithm, digits, period }) => ({ issuer, account, secret, algorithm, digits, period }));

test('importTotpPayload imports andOTP JSON exports and counts skipped HOTP/Steam/invalid entries', async () => {
  const mockStorage = makeChromeStorageMock();
  const restore = setupBasicChromeEnv(mockStorage);
  try {
    const andOtpJson = JSON.stringify([
      { secret: SAMPLE_SECRETS.okx1, issuer: 'GitHub', label: 'dev@example.com', digits: 6, type: 'TOTP', algorithm: 'SHA1', thumbnail: 'Default', last_used: 0, used_frequency: 0, period: 30, tags: [] },
      { secret: SAMPLE_SECRETS.okx2, issuer: 'Kraken', label: 'sec@example.com', digits: 8, type: 'TOTP', algorithm: 'SHA256', period: 60, tags: [] },
      { secret: SAMPLE_SECRETS.kcex, issuer: 'Counter', label: 'hotp@example.com', digits: 6, type: 'HOTP', algorithm: 'SHA1', counter: 3, tags: [] },
      { secret: SAMPLE_SECRETS.czrex, issuer: 'Steam', label: 'gamer', digits: 5, type: 'STEAM', algorithm: 'SHA1', period: 30, tags: [] },
      { secret: 'not-base32!', issuer: 'Broken', label: 'bad@example.com', digits: 6, type: 'TOTP', algorithm: 'SHA1', period: 30, tags: [] }
    ]);

    const res = await importTotpPayload(andOtpJson);
    assert.equal(res.imported, 2);
    assert.equal(res.skipped, 3);
    const entries = JSON.parse(await exportTotpVault('json')).entries;
    assert.deepEqual(totpFields(entries), [
      { issuer: 'GitHub', account: 'dev@example.com', secret: SAMPLE_SECRETS.okx1, algorithm: 'SHA1', digits: 6, period: 30 },
      { issuer: 'Kraken', account: 'sec@example.com', secret: SAMPLE_SECRETS.okx2, algorithm: 'SHA256', digits: 8, period: 60 }
    ]);

    await assert.rejects(
      () => importTotpPayload(JSON.stringify([{ secret: SAMPLE_SECRETS.kcex, issuer: 'Counter', label: 'x', type: 'HOTP', counter: 1 }])),
      /TOTP_IMPORT_EMPTY/
    );
  } finally {
    restore();
  }
});

test('importTotpPayload imports Stratum JSON backups and skips non-TOTP authenticators', async () => {
  const mockStorage = makeChromeStorageMock();
  const restore = setupBasicChromeEnv(mockStorage);
  try {
    const stratumJson = JSON.stringify({
      Authenticators: [
        { Type: 2, Icon: 'github', Issuer: 'GitHub', Username: 'dev@example.com', Secret: SAMPLE_SECRETS.okx1, Pin: null, Algorithm: 0, Digits: 6, Period: 30, Counter: 0, Ranking: 0, CopyCount: 0 },
        { Type: 2, Icon: null, Issuer: 'Kraken', Username: null, Secret: SAMPLE_SECRETS.okx2, Pin: null, Algorithm: 2, Digits: 8, Period: 60, Counter: 0, Ranking: 1, CopyCount: 0 },
        { Type: 1, Icon: null, Issuer: 'Counter', Username: 'hotp@example.com', Secret: SAMPLE_SECRETS.kcex, Pin: null, Algorithm: 0, Digits: 6, Period: 30, Counter: 4, Ranking: 2, CopyCount: 0 },
        { Type: 4, Icon: null, Issuer: 'Steam', Username: 'gamer', Secret: SAMPLE_SECRETS.czrex, Pin: null, Algorithm: 0, Digits: 5, Period: 30, Counter: 0, Ranking: 3, CopyCount: 0 }
      ],
      Categories: [],
      AuthenticatorCategories: [],
      CustomIcons: []
    });

    const res = await importTotpPayload(stratumJson);
    assert.equal(res.imported, 2);
    assert.equal(res.skipped, 2);
    const entries = JSON.parse(await exportTotpVault('json')).entries;
    assert.deepEqual(totpFields(entries), [
      { issuer: 'GitHub', account: 'dev@example.com', secret: SAMPLE_SECRETS.okx1, algorithm: 'SHA1', digits: 6, period: 30 },
      { issuer: 'Kraken', account: '', secret: SAMPLE_SECRETS.okx2, algorithm: 'SHA512', digits: 8, period: 60 }
    ]);
  } finally {
    restore();
  }
});

test('importTotpPayload imports Proton Authenticator JSON exports and skips non-TOTP/invalid entries', async () => {
  const mockStorage = makeChromeStorageMock();
  const restore = setupBasicChromeEnv(mockStorage);
  try {
    const protonJson = JSON.stringify({
      version: 1,
      entries: [
        { id: '00000000-0000-4000-8000-000000000001', content: { uri: `otpauth://totp/GitHub:dev%40example.com?secret=${SAMPLE_SECRETS.okx1}&issuer=GitHub&algorithm=SHA1&digits=6&period=30`, entry_type: 'Totp', name: 'dev@example.com' }, note: null },
        { id: '00000000-0000-4000-8000-000000000002', content: { uri: `otpauth://totp/Kraken:sec%40example.com?secret=${SAMPLE_SECRETS.okx2}&issuer=Kraken&algorithm=SHA512&digits=8&period=60`, entry_type: 'Totp', name: 'sec@example.com' }, note: 'work' },
        { id: '00000000-0000-4000-8000-000000000003', content: { uri: `steam://${SAMPLE_SECRETS.kcex}`, entry_type: 'Steam', name: 'gamer' }, note: null },
        { id: '00000000-0000-4000-8000-000000000004', content: { uri: 'otpauth://totp/Broken:bad%40example.com?issuer=Broken', entry_type: 'Totp', name: 'bad@example.com' }, note: null }
      ]
    });

    const res = await importTotpPayload(protonJson);
    assert.equal(res.imported, 2);
    assert.equal(res.skipped, 2);
    const entries = JSON.parse(await exportTotpVault('json')).entries;
    assert.deepEqual(totpFields(entries), [
      { issuer: 'GitHub', account: 'dev@example.com', secret: SAMPLE_SECRETS.okx1, algorithm: 'SHA1', digits: 6, period: 30 },
      { issuer: 'Kraken', account: 'sec@example.com', secret: SAMPLE_SECRETS.okx2, algorithm: 'SHA512', digits: 8, period: 60 }
    ]);
  } finally {
    restore();
  }
});

test('multi-account OKX disambiguates by typed/matched/unique-masked email or returns choose when ambiguous', async () => {
  const mockStorage = makeChromeStorageMock();
  const restore = setupBasicChromeEnv(mockStorage);
  try {
    const now = 1_700_000_000_000;
    await importTotpPayload([
      `otpauth://totp/Okex:OKEx.com--tomaandreioff@gmail.com?secret=${SAMPLE_SECRETS.okx1}&issuer=Okex`,
      `otpauth://totp/Okex:OKEx.com--tomaandreiw@gmail.com?secret=${SAMPLE_SECRETS.okx2}&issuer=Okex`,
      `otpauth://totp/kcex:ined/kcex?secret=${SAMPLE_SECRETS.kcex}&issuer=kcex`,
      `otpauth://totp/czrex:tomaandreiw@gmail.com-CZR?secret=${SAMPLE_SECRETS.czrex}&issuer=czrex`,
      `otpauth://totp/onebullex:tomaandreiw@gmail.com?secret=${SAMPLE_SECRETS.onebullex}&issuer=onebullex`
    ].join('\n'), {}, now);

    // No email clue -> ambiguous chooser
    const noCue = await getTotpCandidatesForSite('https://www.okx.com', {}, now);
    assert.equal(noCue.status, 'choose');
    assert.equal(noCue.count, 2);
    assert.equal(noCue.candidates.length, 2);

    // Ambiguous mask "t***@gmail.com" matches both tomaandreioff@gmail.com and tomaandreiw@gmail.com equally -> choose
    const ambigMask = await getTotpCandidatesForSite('https://www.okx.com', { maskedEmail: 't***@gmail.com' }, now);
    assert.equal(ambigMask.status, 'choose');
    assert.equal(ambigMask.count, 2);

    // Auto-select via lastTypedEmail
    const byTyped = await getTotpCandidatesForSite('https://www.okx.com', { lastTypedEmail: 'tomaandreiw@gmail.com' }, now);
    assert.equal(byTyped.status, 'found');
    assert.equal(byTyped.resolvedByAccount, true);
    assert.equal(byTyped.accountEmail, 'tomaandreiw@gmail.com');

    // Auto-select via matchedEmailAccount
    const byMatchedMail = await getTotpCandidatesForSite('https://www.okx.com', { matchedEmailAccount: 'tomaandreioff@gmail.com' }, now);
    assert.equal(byMatchedMail.status, 'found');
    assert.equal(byMatchedMail.resolvedByAccount, true);
    assert.equal(byMatchedMail.accountEmail, 'tomaandreioff@gmail.com');

    // Auto-select via unique maskedEmail
    const byUniqueMask = await getTotpCandidatesForSite('https://www.okx.com', { maskedEmail: 'toma***off@gmail.com' }, now);
    assert.equal(byUniqueMask.status, 'found');
    assert.equal(byUniqueMask.resolvedByAccount, true);
    assert.equal(byUniqueMask.accountEmail, 'tomaandreioff@gmail.com');

    // listAllTotpCodes puts OKX cards first with isCurrentSite = true
    const allList = await listAllTotpCodes('https://www.okx.com', {}, now);
    assert.equal(allList.status, 'ok');
    assert.equal(allList.count, 5);
    assert.equal(allList.items[0].isCurrentSite, true);
    assert.equal(allList.items[1].isCurrentSite, true);
    assert.equal(allList.items[2].isCurrentSite, false);
    assert.equal(allList.items[3].isCurrentSite, false);
    assert.equal(allList.items[4].isCurrentSite, false);
  } finally {
    restore();
  }
});

test('inline OKX multi-account flow shows 🔐 2FA (2) chooser and auto-selects when login email was typed', async () => {
  const fieldsSource = readFileSync(new URL('../src/fields.js', import.meta.url), 'utf8');
  const contentSource = readFileSync(new URL('../src/content.js', import.meta.url), 'utf8')
    .replaceAll('if (!event.isTrusted) return;', '')
    .replaceAll('if (event.isTrusted) ', '');

  const mockStorage = makeChromeStorageMock({
    autoWatch: true,
    totpEnabled: true,
    detailedPopup: false,
    senders: {},
    learnedSenders: {},
    accountSelections: {},
    learnedAccounts: {}
  });
  const prior = {
    chrome: globalThis.chrome,
    fetch: globalThis.fetch,
    setInterval: globalThis.setInterval
  };
  let bgListener;
  let activeContentListener;
  let activeTabUrl = 'https://www.okx.com/account/login-verify';

  globalThis.setInterval = () => 1;
  globalThis.chrome = {
    storage: {
      ...mockStorage.storage,
      onChanged: { addListener() {} }
    },
    identity: { getAuthToken: async () => ({ token: 'tok' }), removeCachedAuthToken: async () => {} },
    tabs: {
      get: async () => ({ id: 9, url: activeTabUrl }),
      create: async () => ({}),
      sendMessage: async (_tabId, msg) => (activeContentListener ? new Promise(resolve => activeContentListener(msg, {}, resolve)) : null),
      onRemoved: { addListener() {} },
      onUpdated: { addListener() {} }
    },
    contextMenus: { removeAll: async () => {}, create: () => {} },
    alarms: { create: () => {} },
    offscreen: { createDocument: async () => {} },
    runtime: {
      id: 'ongiekgidmkffdhgmjmlnjjgoggojoak',
      getURL: path => `chrome-extension://ongiekgidmkffdhgmjmlnjjgoggojoak/${path.replace(/^\/+/, '')}`,
      getContexts: async () => [],
      onMessage: { addListener(fn) { bgListener = fn; } },
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} }
    }
  };
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ messages: [] }) });

  try {
    await addTotpAccount(`otpauth://totp/Okex:OKEx.com--tomaandreioff@gmail.com?secret=${SAMPLE_SECRETS.okx1}&issuer=Okex`);
    await addTotpAccount(`otpauth://totp/Okex:OKEx.com--tomaandreiw@gmail.com?secret=${SAMPLE_SECRETS.okx2}&issuer=Okex`);
    await importBackground(`../src/background.js?multi=${Math.random()}`);

    // Scenario A: Ambiguous OKX 2FA page shows 🔐 2FA (2) chip and opens chooser with both email accounts
    const ambigDom = new JSDOM(`
      <main>
        <h1>OKX Security Verification</h1>
        <label for="totp">Google Authenticator code</label>
        <input id="totp" maxlength="6" inputmode="numeric">
      </main>
    `, { url: 'https://www.okx.com/account/login-verify', runScripts: 'outside-only' });

    try {
      ambigDom.window.crypto.randomUUID = (() => { let n = 0; return () => `a-${++n}`; })();
      ambigDom.window.setInterval = () => 1;
      ambigDom.window.chrome = {
        storage: {
          local: { get: async k => mockStorage.storage.local.get(k), set: async o => mockStorage.storage.local.set(o) },
          onChanged: { addListener() {} }
        },
        runtime: {
          onMessage: { addListener(fn) { activeContentListener = fn; } },
          sendMessage: async req => new Promise(resolve => bgListener(req, { tab: { id: 9 }, frameId: 0, url: 'https://www.okx.com/account/login-verify' }, resolve))
        }
      };

      ambigDom.window.eval(fieldsSource);
      evaluateContent(ambigDom.window, contentSource);

      let chip;
      for (let i = 0; i < 30; i++) {
        chip = inlineChip(ambigDom.window.document);
        if (chip?.textContent === '🔐 2FA (2)') break;
        await new Promise(r => setTimeout(r, 25));
      }
      assert.ok(chip, 'Expected floating chip on OKX 2FA page');
      assert.equal(chip.textContent, '🔐 2FA (2)');

      chip.click();
      await new Promise(r => setTimeout(r, 20));

      const panelHost = ambigDom.window.document.querySelector('#codesnap-inline-panel');
      assert.ok(panelHost, 'Expected inline chooser panel to open');
      const panelText = panelHost.shadowRoot.textContent;
      assert.match(panelText, /tomaandreioff@gmail\.com/);
      assert.match(panelText, /tomaandreiw@gmail\.com/);

      const pickBtns = [...panelHost.shadowRoot.querySelectorAll('.totp-pick-btn')];
      assert.equal(pickBtns.length, 2);

      // Click second candidate (tomaandreiw@gmail.com / okx2)
      const beforeGen = (await generateTotpCode({ secret: SAMPLE_SECRETS.okx2 }, Date.now())).code;
      pickBtns[1].click();

      const totpInput = ambigDom.window.document.querySelector('#totp');
      const deadline = Date.now() + 5_000;
      while (!totpInput.value && Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 25));
      }
      const afterGen = (await generateTotpCode({ secret: SAMPLE_SECRETS.okx2 }, Date.now())).code;
      assert.ok(totpInput.value === beforeGen || totpInput.value === afterGen, `Expected okx2 code, got ${totpInput.value}`);
    } finally {
      ambigDom.window.close();
    }

    // Scenario B: Typing email on login step saves __cs_login_email and auto-selects on redirected 2FA page
    const loginDom = new JSDOM(`
      <form>
        <input id="email" type="email" autocomplete="username">
      </form>
    `, { url: 'https://www.okx.com/account/login', runScripts: 'outside-only' });
    let capturedSessionEmail;
    try {
      loginDom.window.crypto.randomUUID = (() => { let n = 0; return () => `l-${++n}`; })();
      loginDom.window.setInterval = () => 1;
      loginDom.window.chrome = {
        storage: {
          local: { get: async k => mockStorage.storage.local.get(k), set: async o => mockStorage.storage.local.set(o) },
          onChanged: { addListener() {} }
        },
        runtime: {
          onMessage: { addListener(fn) { activeContentListener = fn; } },
          sendMessage: async req => new Promise(resolve => bgListener(req, { tab: { id: 9 }, frameId: 0, url: 'https://www.okx.com/account/login' }, resolve))
        }
      };
      loginDom.window.eval(fieldsSource);
      evaluateContent(loginDom.window, contentSource);

      const emailInput = loginDom.window.document.querySelector('#email');
      emailInput.value = 'tomaandreiw@gmail.com';
      emailInput.dispatchEvent(new loginDom.window.Event('input', { bubbles: true }));
      capturedSessionEmail = loginDom.window.sessionStorage.getItem('__cs_login_email');
      assert.ok(capturedSessionEmail);
      assert.equal(JSON.parse(capturedSessionEmail).email, 'tomaandreiw@gmail.com');
    } finally {
      loginDom.window.close();
    }

    const verifyDom = new JSDOM(`
      <main>
        <h1>OKX Security Verification</h1>
        <label for="totp">Google Authenticator code</label>
        <input id="totp" maxlength="6" inputmode="numeric">
      </main>
    `, { url: 'https://www.okx.com/account/login-verify', runScripts: 'outside-only' });
    try {
      verifyDom.window.sessionStorage.setItem('__cs_login_email', capturedSessionEmail);
      verifyDom.window.crypto.randomUUID = (() => { let n = 0; return () => `v-${++n}`; })();
      verifyDom.window.setInterval = () => 1;
      verifyDom.window.chrome = {
        storage: {
          local: { get: async k => mockStorage.storage.local.get(k), set: async o => mockStorage.storage.local.set(o) },
          onChanged: { addListener() {} }
        },
        runtime: {
          onMessage: { addListener(fn) { activeContentListener = fn; } },
          sendMessage: async req => new Promise(resolve => bgListener(req, { tab: { id: 9 }, frameId: 0, url: 'https://www.okx.com/account/login-verify' }, resolve))
        }
      };

      verifyDom.window.eval(fieldsSource);
      evaluateContent(verifyDom.window, contentSource);

      const beforeExpected = (await generateTotpCode({ secret: SAMPLE_SECRETS.okx2 }, Date.now())).code;
      const chipLiveRe = /^(?:\d{6}\s·\s\d+s|⏳\s*\d+s\s→\sновый)$/;
      let autoChip;
      for (let i = 0; i < 30; i++) {
        autoChip = inlineChip(verifyDom.window.document);
        if (autoChip && chipLiveRe.test(autoChip.textContent ?? '')) break;
        await new Promise(r => setTimeout(r, 25));
      }
      const afterExpected = (await generateTotpCode({ secret: SAMPLE_SECRETS.okx2 }, Date.now())).code;
      assert.ok(autoChip, 'Expected auto-resolved TOTP chip');
      assert.ok(
        autoChip.textContent.startsWith(beforeExpected) || autoChip.textContent.startsWith(afterExpected) || /^⏳\s*\d+s\s→\sновый$/.test(autoChip.textContent),
        `Expected chip to show okx2 code (${beforeExpected}/${afterExpected}) or grace countdown, got ${autoChip.textContent}`
      );
      assert.match(autoChip.title, /tomaandreiw@gmail\.com/);
    } finally {
      verifyDom.window.close();
    }
  } finally {
    Object.assign(globalThis, prior);
  }
});

test('BloFin label variants, unattributed email fallback and stale hint refresh match blofin.com', async () => {
  const mockStorage = makeChromeStorageMock();
  const restore = setupBasicChromeEnv(mockStorage);
  try {
    const p1 = parseTotpInput(`otpauth://totp/BloFin-trader1@gmail.com?secret=${SAMPLE_SECRETS.okx1}`);
    assert.equal(p1.issuer, 'BloFin');
    assert.equal(p1.domain, 'blofin.com');

    const p2 = parseTotpInput(`otpauth://totp/trader2@gmail.com-BloFin?secret=${SAMPLE_SECRETS.okx2}`);
    assert.equal(p2.issuer, 'BloFin');
    assert.equal(p2.domain, 'blofin.com');

    const p3 = parseTotpInput(SAMPLE_SECRETS.kcex, { issuer: 'BloFin1', account: 'trader3@gmail.com' });
    assert.equal(p3.domain, 'blofin.com');

    // Simulate stale 1.1.0 hints lacking domain/matchDomains/unattributed upgrade
    await addTotpAccount(`otpauth://totp/BloFin1:trader1@gmail.com?secret=${SAMPLE_SECRETS.okx1}&issuer=BloFin1`);
    mockStorage.localData.totpSiteHints = [
      { id: mockStorage.localData.totpSiteHints[0].id, issuer: 'BloFin1', account: 'trader1@gmail.com', domain: '', matchDomains: [], matchNames: ['blofin1'] }
    ];
    const refreshed = await refreshTotpSiteHints();
    assert.equal(refreshed.ok, true);
    assert.equal(refreshed.updated, true);

    const blofinRes = await getTotpCandidatesForSite('https://blofin.com');
    assert.equal(blofinRes.status, 'found');
    assert.equal(blofinRes.issuer, 'BloFin1');
    assert.equal(blofinRes.domain, 'blofin.com');

    // Email-only entry (no site label) matches only via lastTypedEmail/pageEmails on blofin.com
    mockStorage.localData.totpVault = null;
    mockStorage.localData.totpSiteHints = [];
    await addTotpAccount(`otpauth://totp/mywallet@gmail.com?secret=${SAMPLE_SECRETS.czrex}`);
    const withoutEmail = await getTotpCandidatesForSite('https://blofin.com');
    assert.equal(withoutEmail.status, 'none');
    const withEmail = await getTotpCandidatesForSite('https://blofin.com', { lastTypedEmail: 'mywallet@gmail.com' });
    assert.equal(withEmail.status, 'found');
    assert.equal(withEmail.accountEmail, 'mywallet@gmail.com');
  } finally {
    restore();
  }
});

test('BloFin SPA 6-box, maxlength="6" and aria-hidden overlay 2FA forms detect authenticator & insert on click', async () => {
  const fieldsSource = readFileSync(new URL('../src/fields.js', import.meta.url), 'utf8');
  const contentSource = readFileSync(new URL('../src/content.js', import.meta.url), 'utf8')
    .replaceAll('if (!event.isTrusted) return;', '')
    .replaceAll('if (event.isTrusted) ', '');

  const mockStorage = makeChromeStorageMock({
    autoWatch: true,
    totpEnabled: true,
    detailedPopup: false,
    senders: {},
    learnedSenders: {},
    accountSelections: {},
    learnedAccounts: {}
  });
  const prior = {
    chrome: globalThis.chrome,
    fetch: globalThis.fetch,
    setInterval: globalThis.setInterval
  };
  let bgListener;
  let activeContentListener;

  globalThis.setInterval = () => 1;
  globalThis.chrome = {
    storage: {
      ...mockStorage.storage,
      onChanged: { addListener() {} }
    },
    identity: { getAuthToken: async () => ({ token: 'tok' }), removeCachedAuthToken: async () => {} },
    tabs: {
      get: async () => ({ id: 12, url: 'https://blofin.com/en/login?redirect=%2Fen%2F' }),
      create: async () => ({}),
      sendMessage: async (_tabId, msg) => (activeContentListener ? new Promise(resolve => activeContentListener(msg, {}, resolve)) : null),
      onRemoved: { addListener() {} },
      onUpdated: { addListener() {} }
    },
    contextMenus: { removeAll: async () => {}, create: () => {} },
    alarms: { create: () => {} },
    offscreen: { createDocument: async () => {} },
    runtime: {
      id: 'ongiekgidmkffdhgmjmlnjjgoggojoak',
      getURL: path => `chrome-extension://ongiekgidmkffdhgmjmlnjjgoggojoak/${path.replace(/^\/+/, '')}`,
      getContexts: async () => [],
      onMessage: { addListener(fn) { bgListener = fn; } },
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} }
    }
  };
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ messages: [] }) });

  try {
    await addTotpAccount(`otpauth://totp/BloFin:user@blofin.example?secret=${SAMPLE_SECRETS.okx1}&issuer=BloFin`);
    await importBackground(`../src/background.js?blofin=${Math.random()}`);

    const layouts = [
      {
        name: 'deep-form-nested-6cell-with-hidden-step1',
        html: `
          <div class="auth-card">
            <div class="step1" style="display:none">
              <input name="email" type="text" value="user@blofin.example">
              <input name="password" type="password" value="secret">
            </div>
            <div class="card-header"><span>←</span><h1>Google Authenticator</h1></div>
            <p>Enter the Google Authenticator code</p>
            <form>
              <div><div><div><div><div><div><div>
                ${'<input maxlength="1" autocomplete="off">'.repeat(6)}
              </div></div></div></div></div></div></div>
              <button type="submit">Confirm</button>
              <a href="#trouble">Unable to verify?</a>
            </form>
          </div>
        `,
        readValue: doc => [...doc.querySelectorAll('form input')].map(i => i.value).join('')
      },
      {
        name: 'six-inputs-maxlength-6',
        html: `
          <div class="auth-card">
            <h2>Google Authenticator</h2>
            <p>Enter the Google Authenticator code</p>
            <form class="otp-form">
              <div class="otp-row">
                ${'<input type="tel" maxlength="6" inputmode="numeric">'.repeat(6)}
              </div>
              <button type="button">Confirm</button>
            </form>
          </div>
        `,
        readValue: doc => [...doc.querySelectorAll('.otp-row input')].map(i => i.value).join('')
      },
      {
        name: 'aria-hidden-overlay-input-with-6-decorative-slots',
        html: `
          <div class="auth-card">
            <h2>Google Authenticator</h2>
            <p>Enter the Google Authenticator code</p>
            <div class="otp-wrapper">
              <input id="overlay-otp" aria-hidden="true" tabindex="0" inputmode="numeric" maxlength="6">
              <div class="slots">
                <div class="slot"></div><div class="slot"></div><div class="slot"></div>
                <div class="slot"></div><div class="slot"></div><div class="slot"></div>
              </div>
            </div>
          </div>
        `,
        wireDom: doc => {
          const input = doc.querySelector('#overlay-otp');
          const slots = [...doc.querySelectorAll('.slot')];
          input.addEventListener('paste', e => {
            e.preventDefault();
            const text = (e.clipboardData?.getData('text/plain') || '').slice(0, 6);
            slots.forEach((s, idx) => { s.textContent = text[idx] ?? ''; });
          });
        },
        readValue: doc => [...doc.querySelectorAll('.slot')].map(s => s.textContent.trim()).join('')
      }
    ];

    for (const layout of layouts) {
      const dom = new JSDOM(`<!doctype html><body>${layout.html}</body>`, {
        url: 'https://blofin.com/en/login?redirect=%2Fen%2F',
        runScripts: 'outside-only'
      });
      try {
        layout.wireDom?.(dom.window.document);
        dom.window.crypto.randomUUID = (() => { let n = 0; return () => `bf-${layout.name}-${++n}`; })();
        dom.window.setInterval = () => 1;
        dom.window.chrome = {
          storage: {
            local: { get: async k => mockStorage.storage.local.get(k), set: async o => mockStorage.storage.local.set(o) },
            onChanged: { addListener() {} }
          },
          runtime: {
            onMessage: { addListener(fn) { activeContentListener = fn; } },
            sendMessage: async req => new Promise(resolve => bgListener(req, { tab: { id: 12 }, frameId: 0, url: 'https://blofin.com/en/login?redirect=%2Fen%2F' }, resolve))
          }
        };

        dom.window.eval(fieldsSource);
        const detected = dom.window.VerificationFields.detect(dom.window.document, { allow2fa: true });
        assert.ok(detected, `${layout.name}: expected VerificationFields.detect to find 2FA field`);
        assert.equal(detected.channel, 'authenticator', `${layout.name}: expected channel=authenticator`);

        evaluateContent(dom.window, contentSource);
        const liveChipRe = /^(?:\d{6}\s·\s\d+s|⏳\s*\d+s\s→\sновый)$/;
        let chip;
        for (let i = 0; i < 30; i++) {
          chip = inlineChip(dom.window.document);
          if (chip && liveChipRe.test(chip.textContent ?? '')) break;
          await new Promise(r => setTimeout(r, 25));
        }
        assert.ok(chip && liveChipRe.test(chip.textContent ?? ''), `${layout.name}: expected live 2FA chip, got ${chip?.textContent}`);

        const beforeGen = (await generateTotpCode({ secret: SAMPLE_SECRETS.okx1 }, Date.now())).code;
        chip.click();
        for (let i = 0; i < 150; i++) {
          if (chip.textContent === '✓' && layout.readValue(dom.window.document).length === 6) break;
          await new Promise(r => setTimeout(r, 25));
        }
        const afterGen = (await generateTotpCode({ secret: SAMPLE_SECRETS.okx1 }, Date.now())).code;
        const val = layout.readValue(dom.window.document);
        assert.ok(val === beforeGen || val === afterGen, `${layout.name}: expected code ${beforeGen}/${afterGen}, got ${val}`);
      } finally {
        dom.window.close();
      }
    }
  } finally {
    Object.assign(globalThis, prior);
  }
});

test('importTotpPayload accepts Authenticator.cc numeric type 1 (TOTP), skips HOTP type 2, and exportTotpAccountUri returns raw Base32 secret', async () => {
  const mockStorage = makeChromeStorageMock();
  const restore = setupBasicChromeEnv(mockStorage);
  try {
    const authCcNumericJson = JSON.stringify({
      entryTotp: {
        issuer: 'GitHub',
        account: 'dev@example.com',
        secret: SAMPLE_SECRETS.okx1,
        type: 1,
        digits: 6,
        period: 30
      },
      entryHotp: {
        issuer: 'LegacyHotp',
        account: 'old@example.com',
        secret: SAMPLE_SECRETS.okx2,
        type: 2
      }
    });
    const res = await importTotpPayload(authCcNumericJson);
    assert.equal(res.imported, 1);
    assert.equal(res.total, 1);

    const listed = await listAllTotpCodes('https://github.com');
    assert.equal(listed.count, 1);
    assert.equal(listed.items[0].issuer, 'GitHub');

    const exported = await exportTotpAccountUri(listed.items[0].id);
    assert.equal(exported.secret, SAMPLE_SECRETS.okx1);
    assert.match(exported.uri, new RegExp(`secret=${SAMPLE_SECRETS.okx1}`));
  } finally {
    restore();
  }
});
