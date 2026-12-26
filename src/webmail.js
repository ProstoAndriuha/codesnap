// Classic content-script module for local webmail DOM reading (zero network, zero servers).
globalThis.CodeSnapWebmail = (() => {
  const PROVIDERS = {
    gmail: { name: 'Gmail Web', hosts: ['mail.google.com'] },
    yandex: { name: 'Яндекс Почта', hosts: ['mail.yandex.ru', 'mail.yandex.com', 'mail.yandex.by', 'mail.yandex.kz', '360.yandex.ru'] },
    outlook: { name: 'Outlook', hosts: ['outlook.live.com', 'outlook.office.com', 'outlook.office365.com', 'outlook.cloud.microsoft'] },
    yahoo: { name: 'Yahoo Mail', hosts: ['mail.yahoo.com'] },
    mailru: { name: 'Mail.ru', hosts: ['e.mail.ru', 'octavius.mail.ru'] },
    proton: { name: 'Proton Mail', hosts: ['mail.proton.me'] },
    icloud: { name: 'iCloud Mail', hosts: ['www.icloud.com', 'icloud.com'] },
    zoho: { name: 'Zoho Mail', hosts: ['mail.zoho.com', 'mail.zoho.eu', 'mail.zoho.in', 'mail.zoho.com.au'] },
    rambler: { name: 'Рамблер/почта', hosts: ['mail.rambler.ru'] },
    fastmail: { name: 'Fastmail', hosts: ['app.fastmail.com', 'www.fastmail.com'] },
    aol: { name: 'AOL Mail', hosts: ['mail.aol.com'] },
    gmx: { name: 'GMX / Mail.com', hosts: ['3c.gmx.net', '3c-bap.gmx.com', '3c-bap.mail.com', 'navigator.gmx.com', 'navigator-bs.gmx.com'] }
  };

  const SELECTORS = {
    gmail: {
      account: ['a[aria-label*="@"]', '[data-email]'],
      subject: ['h2.hP', '[data-legacy-thread-id] h2'],
      sender: ['[email]', '.gD', '.go'],
      time: ['.g3', 'span[title][alt]'],
      body: ['.a3s.aiL', '.a3s', '[data-message-id]'],
      rows: ['tr.zA', '[role="row"]'],
      rowSender: ['[email]', '.yW span', '.zF'],
      rowSubject: ['.bog', '.y6 span'],
      rowSnippet: ['.y2'],
      rowTime: ['.xW span', '.xW'],
      rowUnread: 'tr.zE, .zE'
    },
    yandex: {
      account: ['[data-testid="user-account-email"]', '.user-account__subname', '.mail-User-Name'],
      subject: ['.mail-Message-Toolbar-Subject', '[data-testid="message-subject"]', 'h1[class*="Subject"]'],
      sender: ['[data-testid="message-sender-email"]', '.mail-Message-Sender-Email', '[data-email]', '[class*="SenderEmail"]', '.ns-view-message-head-sender'],
      time: ['[data-testid="message-date"]', '.mail-Message-Head-RecievedDate', 'time', '[class*="MessageDate"]'],
      body: ['.mail-Message-Body-Content', '[data-testid="message-body"]', '.ns-view-message-body', '[class*="MessageBody"]'],
      rows: ['.mail-MessageSnippet', '[data-testid="messages-list_message-item"]', '.ns-view-messages-item-wrap', '[data-testid*="message-item"]'],
      rowSender: ['.mail-MessageSnippet-FromText', '[data-testid*="sender"]', '[title*="@"]'],
      rowSubject: ['.mail-MessageSnippet-Item_subject', '[data-testid*="subject"]'],
      rowSnippet: ['.mail-MessageSnippet-Item_firstline', '[data-testid*="firstline"]'],
      rowTime: ['.mail-MessageSnippet-Item_date', '[data-testid*="date"]', 'time'],
      rowUnread: '.is-unread, [data-testid*="unread"], [class*="unread" i]'
    },
    outlook: {
      account: ['[data-testid="mectrl_currentAccount_secondary"]', '#mectrl_currentAccount_secondary'],
      subject: ['[role="heading"][aria-level="2"]', '[data-testid="MessageSubject"]', '.allowTextSelection'],
      sender: ['[data-testid="SenderPersona"]', '[aria-label*="@"]'],
      time: ['[data-testid="SentReceivedTime"]', 'time[datetime]', 'time', '[aria-label*="AM" i]', '[aria-label*="PM" i]'],
      body: ['[data-test-id="mail-message-body"]', '[aria-label="Message body"]', '[aria-label="Текст сообщения"]'],
      rows: ['[role="option"][aria-label]', '[data-convid]'],
      rowSender: ['[title*="@"]'],
      rowSubject: ['[data-testid="subject"]'],
      rowSnippet: [],
      rowTime: ['time[datetime]', 'time', '[title*=":"]'],
      rowUnread: '[data-unread="true"], [aria-label*="Unread" i], [aria-label*="Непрочитан" i]'
    },
    yahoo: {
      account: ['[data-test-id="account-menu-email"]', '#ybarAccountProfile'],
      subject: ['[data-test-id="message-group-subject"]', 'h1'],
      sender: ['[data-test-id="message-from"]', '[data-test-id="sender-email"]'],
      time: ['[data-test-id="message-date"]', 'time'],
      body: ['[data-test-id="message-view-body-content"]', '.msg-body', '[data-test-id="message-body"]'],
      rows: ['[data-test-id="message-list-item"]', '[role="listitem"]'],
      rowSender: ['[data-test-id="senders-span"]', '[title*="@"]'],
      rowSubject: ['[data-test-id="message-subject"]'],
      rowSnippet: ['[data-test-id="snippet"]'],
      rowTime: ['[data-test-id="time"]', 'time'],
      rowUnread: '[data-test-id="unread-indicator"], [aria-label*="unread" i], [data-unread="true"]'
    },
    mailru: {
      account: ['.ph-project__user-name', '[data-testid="whiteline-account"]'],
      subject: ['h2.thread-subject', '.thread__subject', '.letter__subject'],
      sender: ['.letter-contact', '[data-contact-informer-email]', '[title*="@"]'],
      time: ['.letter__date', 'time'],
      body: ['.letter-body', '.js-readmsg-msg__body', '.letter__body'],
      rows: ['a.llc', '.js-letter-list-item', '[data-uidl]'],
      rowSender: ['.ll-crpt', '[title*="@"]'],
      rowSubject: ['.ll-sj__normal', '.ll-sj'],
      rowSnippet: ['.ll-sp__normal', '.ll-sp'],
      rowTime: ['.llc__item_date', 'time'],
      rowUnread: '.llc_new, [class*="unread" i]'
    },
    proton: {
      account: ['[data-testid="heading:userdropdown"]', '.user-dropdown-email'],
      subject: ['[data-testid="conversation-header:subject"]', 'h1'],
      sender: ['[data-testid="message-header:from"]', '[data-testid="recipient-address"]'],
      time: ['[data-testid="item-date"]', 'time'],
      body: ['[data-testid="message-content:body"]', '.message-content'],
      rows: ['[data-testid^="message-item:"]', '[data-shortcut-target="item-container"]'],
      rowSender: ['[data-testid="message-column:sender-address"]'],
      rowSubject: ['[data-testid="message-column:subject"]'],
      rowSnippet: [],
      rowTime: ['[data-testid="item-date-simple"]', 'time'],
      rowUnread: '[data-testid*="unread"], .unread'
    },
    // Fastmail web tab (app.fastmail.com): v-* classes verified against the
    // redesigned UI (fastmail-plus selectors, Nov 2026; unsubscribe-extension
    // fixture). Row inner classes other than -from follow that naming pattern.
    fastmail: {
      account: ['.v-AppSwitcher [title*="@"]', '.v-AppSwitcher [aria-label*="@"]', '[aria-label*="@"]', '[title*="@"]'],
      subject: ['.v-Thread-title h1', 'h1', 'h2'],
      sender: ['.v-MessageCard-header .v-MessageCard-from', '.v-MessageCard-header .v-MessageCard-unknownSender', '[title*="@"]'],
      time: ['.v-MessageCard-header .v-MessageCard-time', '.v-MessageCard-time', 'time'],
      body: ['div.v-Message-body', 'div.v-MessageCard'],
      rows: ['li.v-MailboxItem.u-list-item', 'li.v-MailboxItem'],
      rowSender: ['.v-MailboxItem-from', '[title*="@"]', 'span'],
      rowSubject: ['.v-MailboxItem-subject', '[role="link"]', 'a', 'span'],
      rowSnippet: ['.v-MailboxItem-preview', '.v-MailboxItem-snippet'],
      rowTime: ['.v-MailboxItem-time', 'time'],
      rowUnread: '.v-MailboxItem.is-unread, [aria-label*="Unread" i], [data-unread="true"]'
    },
    // AOL Mail runs on Yahoo Mail's platform, so it reuses the Yahoo selectors.
    aol: {
      account: ['[data-test-id="account-menu-email"]', '#ybarAccountProfile'],
      subject: ['[data-test-id="message-group-subject"]', 'h1'],
      sender: ['[data-test-id="message-from"]', '[data-test-id="sender-email"]'],
      time: ['[data-test-id="message-date"]', 'time'],
      body: ['[data-test-id="message-view-body-content"]', '.msg-body', '[data-test-id="message-body"]'],
      rows: ['[data-test-id="message-list-item"]', '[role="listitem"]'],
      rowSender: ['[data-test-id="senders-span"]', '[title*="@"]'],
      rowSubject: ['[data-test-id="message-subject"]'],
      rowSnippet: ['[data-test-id="snippet"]'],
      rowTime: ['[data-test-id="time"]', 'time'],
      rowUnread: '[data-test-id="unread-indicator"], [aria-label*="unread" i], [data-unread="true"]'
    },
    // GMX / Mail.com (3c interface): row shapes from public filter-list evidence
    // (AdGuard/EasyList rules for the live DOM). MessageListRow is inferred from
    // the observed siblings MessageListAdRow / MessageListSpecialRow — please
    // confirm against the live DOM before merging.
    gmx: {
      account: ['[aria-label*="@"]', '[title*="@"]'],
      subject: ['h1', 'h2'],
      sender: ['[email]', '[data-email]', '[title*="@"]'],
      time: ['time'],
      body: ['[role="main"] article', '[role="main"] [data-message-id]', '[role="main"]'],
      rows: ['tr[data-component="MessageListRow"]', 'list-inbox-item', '[role="row"]', '[role="listitem"]'],
      rowSender: ['[title*="@"]', 'span'],
      rowSubject: ['a', 'span'],
      rowSnippet: [],
      rowTime: ['time'],
      rowUnread: '[aria-label*="Unread" i], [aria-label*="Ungelesen" i], [data-unread="true"]'
    },
  };

  function detectProvider(hostname, pathname = '/') {
    const host = String(hostname ?? '').toLowerCase();
    const path = String(pathname ?? '/').toLowerCase();
    if (/^p\d+-mailweb\.icloud\.com$/.test(host)) return 'icloud';
    for (const [id, info] of Object.entries(PROVIDERS)) {
      if (info.hosts.some(allowed => host === allowed || host.endsWith(`.${allowed}`))) {
        if (id === 'icloud' && host.endsWith('icloud.com') && !host.startsWith('p') && !path.startsWith('/mail')) {
          return null;
        }
        return id;
      }
    }
    return null;
  }

  function unwrapLink(rawUrl) {
    let candidate = rawUrl;

    // Redirectors can be nested (for example, Google wrapping Microsoft SafeLinks).
    // Limit traversal so a malicious URL cannot cause an unbounded loop.
    for (let depth = 0; depth <= 5; depth += 1) {
      let parsed;
      try {
        parsed = new URL(candidate);
      } catch {
        return null;
      }

      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;

      const host = parsed.hostname.toLowerCase();
      let redirectTarget = null;

      if ((host === 'www.google.com' || host === 'google.com') && parsed.pathname === '/url') {
        redirectTarget = parsed.searchParams.get('q') || parsed.searchParams.get('url');
      } else if (host.endsWith('.safelinks.protection.outlook.com')) {
        redirectTarget = parsed.searchParams.get('url');
      } else if (
        host.endsWith('mail.yahoo.com') ||
        host.endsWith('deref-gmx.com') ||
        host.endsWith('deref-mail.com')
      ) {
        redirectTarget = parsed.searchParams.get('redirectUrl') ||
          parsed.searchParams.get('url') ||
          parsed.searchParams.get('u');
      }

      // A normal HTTPS URL, or a known redirector without a target parameter,
      // remains unchanged. HTTP destinations are never returned.
      if (!redirectTarget) {
        return parsed.protocol === 'https:' ? parsed.href : null;
      }

      let resolved;
      try {
        resolved = new URL(redirectTarget);
      } catch {
        return null;
      }

      // Every unwrapped hop must be HTTPS. This rejects javascript:, data:,
      // file:, HTTP downgrade targets, and malformed redirect values.
      if (resolved.protocol !== 'https:') return null;
      candidate = resolved.href;
    }

    // Refuse chains that exceed the maximum supported redirect depth.
    return null;
  }

  const localizedMonths = {
    de: ['jan', 'feb', 'mär', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dez'],
    fr: ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'],
    es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
    pl: ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'],
    uk: ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'],
    tr: ['oca', 'şub', 'mar', 'nis', 'may', 'haz', 'tem', 'ağu', 'eyl', 'eki', 'kas', 'ara'],
  };
  const enMonthAbbrs = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const ruMonthAbbrs = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  const hasMonthWordRe = new RegExp(
    `(?:^|[^A-Za-zА-Яа-яЁёÀ-ž])(?:${[...enMonthAbbrs, ...ruMonthAbbrs, 'май', ...Object.values(localizedMonths).flat()].join('|')})`,
    'iu',
  );

  function monthIndexByName(word) {
    const w = String(word ?? '').toLowerCase();
    if (!w) return -1;
    if (w.startsWith('juin')) return 5; // French juin/juillet share the 3-letter prefix
    if (w.startsWith('juil')) return 6;
    if (w === 'май') return 4;
    for (const table of [enMonthAbbrs, ruMonthAbbrs, ...Object.values(localizedMonths)]) {
      const idx = table.findIndex(abbr => w.startsWith(abbr));
      if (idx >= 0) return idx;
    }
    return -1;
  }

  function parseRelativeTimestamp(rawText, now = Date.now()) {
    const text = String(rawText ?? '').replace(/\s+/g, ' ').trim();
    if (!text) return null;
    if (/(?:вчера|вчора|yesterday|позавчера|hier|ayer|gestern|ieri|wczoraj|dün)/iu.test(text)) return null;

    // "just now" in RU/EN/DE/FR/ES/TR/UK/PL webmail UIs.
    if (/(?:только\s+что|сейчас|just\s*now|moments?\s+ago|gerade\s+eben|à\s+l['’]instant|ahora\s+mismo|hace\s+un\s+momento|şimdi|az\s+önce|щойно|przed\s+chwilą|<\s*1\s*(?:m|min|мин|хв|dk))/iu.test(text)) return now - 5_000;
    const secMatch = /(?:^|\D)(\d{1,2})\s*(?:сек(?:унд[ауыи]?)?|secs?|seconds?|sek(?:unden|und[ayę]?)?|secondes?|seg(?:undos?)?|sn|saniye)(?=$|\P{L})/iu.exec(text);
    if (secMatch) return now - Number(secMatch[1]) * 1000;
    const minMatch = /(?:^|\D)(\d{1,2})\s*(?:мин(?:ут[ауы]?)?|хв(?:илин[аиу]?)?|mins?|minutes?|minuten?|minutos?|minut[ayę]?|dk|dakika|m)(?=$|\P{L})/iu.exec(text);
    if (minMatch) {
      const mins = Number(minMatch[1]);
      return mins <= 20 ? now - mins * 60_000 : null;
    }

    const hasMonthWord = hasMonthWordRe.test(text);
    const hasSlashDate = /\b\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?\b/.test(text);
    const clock = /\b(\d{1,2}):(\d{2})(?:\s*(AM|PM))?\b/i.exec(text);
    if (/^\d{4}-\d{2}-\d{2}T/.test(text) || (clock && (hasMonthWord || hasSlashDate))) {
      const enMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const byName = /(\d{1,2})[.,]?\s+([\p{L}]+)\.?\s*,?\s*(\d{4})?(?:\s*г\.)?/u.exec(text);
      const byNumber = /\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/.exec(text);
      const month = byName ? monthIndexByName(byName[2]) : -1;
      let absolute = text.replace(/\s+at\s+/gi, ' ');
      if (month >= 0) absolute = `${enMonths[month]} ${byName[1]}, ${byName[3] || new Date(now).getFullYear()} ${clock[0]}`;
      if (byNumber) absolute = `${enMonths[Number(byNumber[2]) - 1]} ${byNumber[1]}, ${byNumber[3]} ${clock[0]}`;
      const ts = Date.parse(absolute);
      return Number.isFinite(ts) && now - ts >= -60_000 && now - ts <= 20 * 60_000 ? ts : null;
    }
    // Old units in RU/EN/DE/FR/ES/TR/UK/PL webmail UIs. The bare-clock branch below
    // must never claim a localized "2 Stunden ago" as today's time just because a
    // clock happens to be inside the 20-minute window.
    if (
      /(?:^|\D)\d+\s*(?:ч(?:ас(?:а|ов)?)?|h|hr|hrs|hours?|д(?:н(?:я|ей)?|ays?)?|нед|weeks?|мес|months?|г|years?|std\.?|stunden?|tag(?:e|en)?|wochen?|monat(?:e|en)?|jahr(?:e|en)?|heures?|jours?|semaines?|mois|ans?|années?|horas?|días?|semanas?|meses?|años?|saat|gün|hafta|ay|yıl|годин[аиу]?|дн(?:і|ів|я)?|день|тиждень|тижн(?:і|ів|я)?|місяц(?:ь|і|ів|ями)?|рок(?:и|ів)?|godzin(?:a|y|ę)?|dzień|dni(?:e)?|tygodni(?:e)?|tydzień|miesi(?:ąc|ące|ęcy)|lat(?:a)?|rok)(?=$|[^A-Za-zА-Яа-яЁёÀ-ž])/iu.test(text)
    ) return null;
    if (clock && !hasMonthWord && !hasSlashDate) {
      let hours = Number(clock[1]);
      const minutes = Number(clock[2]);
      const meridiem = clock[3]?.toUpperCase();
      if (meridiem === 'PM' && hours < 12) hours += 12;
      if (meridiem === 'AM' && hours === 12) hours = 0;
      if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
        const dt = new Date(now);
        dt.setHours(hours, minutes, 0, 0);
        const todayTs = dt.getTime();
        if (now - todayTs >= -60_000 && now - todayTs <= 20 * 60_000) return todayTs;
        const yesterdayTs = todayTs - 86_400_000;
        if (now - yesterdayTs >= 0 && now - yesterdayTs <= 20 * 60_000) return yesterdayTs;
        return null;
      }
    }

    if (!hasMonthWord && !hasSlashDate) {
      const parsed = Date.parse(text);
      if (Number.isFinite(parsed) && now - parsed >= -60_000 && now - parsed <= 20 * 60_000) return parsed;
    }
    return null;
  }

  function firstText(root, selectors) {
    for (const sel of selectors ?? []) {
      const el = root.querySelector?.(sel);
      if (!el) continue;
      const emailAttr = el.getAttribute?.('email') || el.getAttribute?.('data-email') || el.getAttribute?.('data-contact-informer-email');
      if (emailAttr && /@/.test(emailAttr)) return emailAttr.trim();
      const text = (el.textContent || el.getAttribute?.('title') || el.getAttribute?.('aria-label') || '').replace(/\s+/g, ' ').trim();
      if (text) return text;
    }
    return '';
  }

  function firstAttrOrText(root, selectors) {
    for (const sel of selectors ?? []) {
      const el = root.querySelector?.(sel);
      if (!el) continue;
      const candidate = el.getAttribute?.('datetime') || el.getAttribute?.('data-email') || el.getAttribute?.('title') || el.getAttribute?.('aria-label') || el.textContent;
      const clean = String(candidate ?? '').replace(/\s+/g, ' ').trim();
      if (clean) return clean;
    }
    return '';
  }

  function extractEmailAddress(text) {
    const match = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.exec(String(text ?? ''));
    return match ? match[0].toLowerCase() : null;
  }

  function parseOutlookRowLabel(label, senderName, timestampText) {
    const text = String(label ?? '').replace(/\s+/g, ' ').trim();
    const clockPattern = /\b\d{1,2}:\d{2}\s*(?:AM|PM)\b/i;
    const labelClock = clockPattern.exec(text);
    const titleClock = clockPattern.exec(String(timestampText ?? ''));
    if (!senderName || !labelClock || !titleClock || labelClock[0].toLowerCase() !== titleClock[0].toLowerCase()) {
      return null;
    }

    const beforeClock = text.slice(0, labelClock.index).trim().replace(/^Unread\s+/i, '');
    const senderTail = beforeClock.slice(senderName.length);
    if (!beforeClock.startsWith(senderName) || (senderTail && !/^\s/.test(senderTail))) return null;

    const preview = text.slice(labelClock.index + labelClock[0].length).trim();
    if (clockPattern.test(preview)) return null;
    return { subject: senderTail.trim(), preview };
  }

  function extractLinksFromContainer(container) {
    const links = [];
    const seen = new Set();
    const doc = container.ownerDocument;
    const collectFrom = root => {
      for (const a of root.querySelectorAll?.('a[href]') ?? []) {
        const raw = a.getAttribute('data-saferedirecturl') || a.getAttribute('data-origin-href') || a.getAttribute('href') || a.href;
        const resolved = unwrapLink(raw);
        if (!resolved || seen.has(resolved)) continue;
        seen.add(resolved);
        const text = (a.textContent || a.getAttribute('aria-label') || a.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 120);
        const parentText = (a.parentElement?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 220);
        links.push({ url: resolved, text, preceding: parentText, surrounding: parentText });
      }
    };
    collectFrom(container);
    for (const frame of container.querySelectorAll?.('iframe') ?? []) {
      try {
        if (frame.contentDocument?.body) collectFrom(frame.contentDocument.body);
      } catch { /* Cross-origin frame ignored. */ }
    }
    return links;
  }

  function containerBodyText(container) {
    let text = (container.textContent || '').replace(/\s+/g, ' ').trim();
    for (const frame of container.querySelectorAll?.('iframe') ?? []) {
      try {
        const frameText = frame.contentDocument?.body?.textContent?.replace(/\s+/g, ' ').trim();
        if (frameText) text = `${text}\n${frameText}`.trim();
      } catch { /* Cross-origin frame ignored. */ }
    }
    return text.slice(0, 16_000);
  }

  function scanDocument(doc, hostname, now = Date.now(), seenTimestamps = new Map()) {
    const provider = detectProvider(hostname, doc.location?.pathname ?? '/');
    if (!provider) return { provider: null, accountEmail: null, messages: [], unreadHints: [] };

    const profile = SELECTORS[provider] ?? {};
    const accountRaw = firstAttrOrText(doc, profile.account ?? ['[aria-label*="@"]', '[title*="@"]']);
    const accountEmail = extractEmailAddress(accountRaw);
    const messages = [];
    const unreadHints = [];

    const bodyCandidates = [];
    for (const sel of profile.body ?? ['[role="main"] article', '[role="main"] [data-message-id]', '[role="main"]']) {
      for (const el of doc.querySelectorAll?.(sel) ?? []) {
        if (!bodyCandidates.includes(el)) bodyCandidates.push(el);
      }
      if (bodyCandidates.length) break;
    }

    const recentBodies = bodyCandidates.map((bodyEl, idx) => {
      const scope = bodyEl.closest?.('[data-message-id], article, [role="region"], [role="main"]') || doc;
      const timeStr = firstAttrOrText(scope, profile.time ?? ['time']) || firstAttrOrText(doc, profile.time ?? []);
      return { bodyEl, idx, scope, timestamp: parseRelativeTimestamp(timeStr, now) };
    }).filter(({ timestamp }) => timestamp !== null);

    if (bodyCandidates.length > 4) {
      // Gmail and Proton render conversations oldest first, which breaks timestamp ties.
      const newestLast = provider === 'gmail' || provider === 'proton';
      recentBodies.sort((a, b) => b.timestamp - a.timestamp || (newestLast ? b.idx - a.idx : a.idx - b.idx));
    }

    for (const { bodyEl, idx, scope, timestamp } of recentBodies) {
      const body = containerBodyText(bodyEl);
      if (body.length < 8) continue;
      const subject = firstText(scope, profile.subject ?? ['h1', 'h2']) || firstText(doc, profile.subject ?? ['h1', 'h2']);
      const from = firstText(scope, profile.sender ?? ['[email]', '[data-email]', '[title*="@"]']) || firstText(doc, profile.sender ?? []);
      messages.push({
        id: `webmail-${provider}-open-${idx}`,
        from,
        subject,
        body,
        html: String(bodyEl.innerHTML ?? '').slice(0, 80_000),
        links: extractLinksFromContainer(bodyEl),
        timestamp,
        accountEmail,
        accountProvider: provider
      });
      if (messages.length === 4) break;
    }

    const rowSelectors = profile.rows ?? ['[role="row"]', '[role="listitem"]'];
    const rowNodes = [];
    for (const sel of rowSelectors) {
      for (const row of doc.querySelectorAll?.(sel) ?? []) {
        if (!rowNodes.includes(row)) rowNodes.push(row);
      }
      if (rowNodes.length) break;
    }

    for (const [idx, row] of rowNodes.slice(0, 25).entries()) {
      const senderSelectors = profile.rowSender ?? ['[email]', '[title*="@"]', 'span'];
      const outlookSender = provider === 'outlook' ? row.querySelector('[title*="@"]') : null;
      const senderEmail = provider === 'outlook' ? extractEmailAddress(outlookSender?.getAttribute('title')) : null;
      const from = senderEmail || firstText(row, senderSelectors) || '';
      const childSubject = firstText(row, profile.rowSubject ?? ['[role="link"]', 'a', 'span']);
      const childSnippet = firstText(row, profile.rowSnippet ?? []);
      const rowText = (row.textContent || '').replace(/\s+/g, ' ').trim();
      const timeStr = firstAttrOrText(row, profile.rowTime ?? ['time']);
      const outlookTimeText = provider === 'outlook'
        ? (profile.rowTime ?? []).map(selector => row.querySelector(selector)).filter(Boolean)
          .flatMap(el => [el.getAttribute('title'), el.getAttribute('aria-label'), el.textContent])
          .find(value => /\b\d{1,2}:\d{2}\s*(?:AM|PM)\b/i.test(value ?? '')) || timeStr
        : timeStr;
      const senderName = outlookSender?.textContent?.replace(/\s+/g, ' ').trim() || '';
      const rowLabelFields = provider === 'outlook' && (!childSubject || !childSnippet)
        ? parseOutlookRowLabel(row.getAttribute?.('aria-label'), senderName, outlookTimeText)
        : null;
      const subject = childSubject || rowLabelFields?.subject || '';
      const snippet = childSnippet || rowLabelFields?.preview || '';
      const outputSubject = provider === 'outlook' ? subject : subject || rowText.slice(0, 120);
      const signatureText = snippet || (provider === 'outlook' ? rowText.slice(-80) : '');
      const sig = `row:${provider}:${from}:${subject}:${signatureText.slice(0, 80)}`;
      let ts = parseRelativeTimestamp(timeStr, now);
      const isUnread = Boolean(
        (profile.rowUnread && (row.matches?.(profile.rowUnread) || row.querySelector?.(profile.rowUnread))) ||
        /unread|непрочитан/i.test(row.getAttribute?.('aria-label') ?? '')
      );
      if (!timeStr && seenTimestamps.has(sig)) {
        ts = seenTimestamps.get(sig);
      }
      if (ts === null) continue;
      const body = [subject, snippet, rowText].filter(Boolean).join('\n').slice(0, 4000);
      if (body.length >= 6) {
        messages.push({
          id: `webmail-${provider}-row-${idx}`,
          from,
          subject: outputSubject,
          body,
          html: '',
          links: [],
          timestamp: ts,
          accountEmail,
          accountProvider: provider,
          snapshotKey: sig
        });
      }
      if (isUnread) {
        unreadHints.push({ provider, accountEmail, from, subject: outputSubject, timestamp: ts });
      }
    }

    return { provider, accountEmail, messages, unreadHints };
  }

  function isPotentialWebmailHost(hostname) {
    const host = String(hostname ?? '').toLowerCase();
    if (/^p\d+-mailweb\.icloud\.com$/.test(host)) return true;
    return Object.values(PROVIDERS).some(info => info.hosts.some(h => host === h || host.endsWith(`.${h}`)));
  }

  if (typeof location !== 'undefined' && typeof document !== 'undefined') {
    if (isPotentialWebmailHost(location.hostname)) {
      let enabled = false;
      let enabledCheckInFlight = false;
      let settingRevision = 0;
      const seenTimestamps = new Map();
      const pushedSignatures = new Set();
      const currentProvider = () => (typeof location !== 'undefined' ? detectProvider(location.hostname, location.pathname) : null);
      const rememberPush = sig => {
        if (pushedSignatures.size > 300) pushedSignatures.clear();
        pushedSignatures.add(sig);
      };
      const recordSnapshots = (pushNew = false) => {
        const provider = currentProvider();
        if (!provider) return { provider: null, accountEmail: null, messages: [], unreadHints: [] };
        const now = Date.now();
        if (seenTimestamps.size > 200) seenTimestamps.clear();
        const scan = scanDocument(document, location.hostname, now, seenTimestamps);
        const newMessages = [];
        const newHints = [];
        for (const msg of scan.messages) {
          if (msg.snapshotKey && !seenTimestamps.has(msg.snapshotKey)) seenTimestamps.set(msg.snapshotKey, msg.timestamp);
          const pushSig = `${msg.id.includes('-open-') ? 'open' : 'row'}:${provider}:${msg.from}:${msg.subject}:${String(msg.body ?? '').slice(0, 140)}:${msg.links?.length ?? 0}`;
          if (!pushedSignatures.has(pushSig)) {
            rememberPush(pushSig);
            newMessages.push(msg);
          }
        }
        for (const hint of scan.unreadHints ?? []) {
          const hintSig = `unread:${provider}:${hint.from}:${hint.subject}`;
          if (!pushedSignatures.has(hintSig)) {
            rememberPush(hintSig);
            newHints.push(hint);
          }
        }
        if (pushNew && (newMessages.length > 0 || newHints.length > 0)) {
          globalThis.chrome?.runtime?.sendMessage?.({
            type: 'WEBMAIL_PUSH',
            provider,
            accountEmail: scan.accountEmail,
            messages: newMessages,
            unreadHints: scan.unreadHints ?? []
          })?.catch?.(() => {});
        }
        return scan;
      };
      let timer = null;
      const notifyReady = () => {
        const provider = currentProvider();
        if (!enabled || !provider) return;
        const scan = recordSnapshots(false);
        globalThis.chrome?.runtime?.sendMessage?.({
          type: 'WEBMAIL_READY',
          provider,
          accountEmail: scan.accountEmail,
          messages: scan.messages,
          unreadHints: scan.unreadHints ?? []
        })?.catch?.(() => {});
      };
      const runtime = globalThis.chrome?.runtime;
      const ensureEnabled = () => {
        const provider = currentProvider();
        if (!provider || enabled || settingRevision || enabledCheckInFlight) return;
        enabledCheckInFlight = true;
        runtime?.sendMessage?.({ type: 'GET_WEBMAIL_ENABLED' })?.then(result => {
          enabledCheckInFlight = false;
          if (settingRevision || !result?.enabled) return;
          enabled = true;
          notifyReady();
        }).catch(() => { enabledCheckInFlight = false; });
      };
      if (typeof MutationObserver === 'function') {
        const obs = new MutationObserver(() => {
          clearTimeout(timer);
          if (typeof location === 'undefined' || typeof document === 'undefined') {
            obs.disconnect();
            return;
          }
          if (enabled) {
            timer = setTimeout(() => {
              if (enabled && typeof location !== 'undefined' && typeof document !== 'undefined') recordSnapshots(true);
            }, 140);
          } else if (currentProvider()) {
            ensureEnabled();
          }
        });
        obs.observe(document.documentElement, { childList: true, characterData: true, subtree: true });
      }
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) return;
        if (enabled) notifyReady();
        else ensureEnabled();
      });
      globalThis.addEventListener?.('popstate', () => {
        if (enabled) notifyReady();
        else ensureEnabled();
      });
      runtime?.onMessage?.addListener((request, sender, respond) => {
        const change = request?.type === 'CONTENT_SETTINGS_CHANGED' && request.area === 'local' && request.changes?.localWebmailEnabled;
        if (change && sender?.id === runtime.id) {
          settingRevision++;
          enabled = change.newValue !== false;
          if (enabled) notifyReady();
          else { seenTimestamps.clear(); pushedSignatures.clear(); }
        }
        if (request?.type === 'SCAN_WEBMAIL') {
          const provider = currentProvider();
          respond(enabled && provider ? { ok: true, ...scanDocument(document, location.hostname, Date.now(), seenTimestamps) } : { ok: false });
          return false;
        }
      });
      ensureEnabled();
    }
  }

  return { PROVIDERS, detectProvider, scanDocument, parseRelativeTimestamp, unwrapLink };
})();
