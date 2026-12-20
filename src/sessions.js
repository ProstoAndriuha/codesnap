import { candidateIsFresh, SEARCH_WINDOW_SECONDS } from './core.js';

const DEFAULT_STORAGE_KEY = 'codesnapSessions';

export class SessionStore {
  #items = new Map();
  #storageKey;
  #hydrated = false;
  #hydratePromise = null;

  constructor(storageKey = DEFAULT_STORAGE_KEY) {
    this.#storageKey = storageKey;
  }

  async hydrate(now = Date.now()) {
    if (this.#hydrated) {
      this.expire(now);
      return;
    }
    if (!this.#hydratePromise) {
      this.#hydratePromise = (async () => {
        try {
          const stored = await chrome.storage?.session?.get?.(this.#storageKey);
          const saved = stored?.[this.#storageKey];
          if (saved && typeof saved === 'object') {
            let pruned = false;
            for (const [key, item] of Object.entries(saved)) {
              if (!item || typeof item !== 'object') { pruned = true; continue; }
              if (now - item.created > SEARCH_WINDOW_SECONDS * 1000) { pruned = true; continue; }
              if (!this.#items.has(key)) this.#items.set(key, item);
            }
            if (pruned) this.#persist();
          }
        } catch { /* Session storage unavailable in unit tests or restricted contexts. */ }
        this.#hydrated = true;
      })();
    }
    await this.#hydratePromise;
    this.expire(now);
  }

  #persist() {
    try {
      const result = chrome.storage?.session?.set?.({
        [this.#storageKey]: Object.fromEntries(this.#items)
      });
      if (result?.catch) result.catch(() => {});
    } catch { /* Best-effort persistence across MV3 worker/event-page restarts. */ }
  }

  start(tabId, origin, siteId, metadata = {}, now = Date.now()) {
    const item = { sessionId: crypto.randomUUID(), tabId, origin, siteId, created: now, startedAt: metadata.startedAt ?? now, fieldId: metadata.fieldId ?? null, siteContext: metadata.siteContext ?? {}, status: 'searching' };
    this.#items.set(tabId, item);
    this.#persist();
    return item;
  }
  get(tabId) { return this.#items.get(tabId); }
  set(tabId, item) {
    this.#items.set(tabId, item);
    this.#persist();
  }
  entries() { return [...this.#items.entries()]; }
  delete(tabId) {
    if (this.#items.delete(tabId)) this.#persist();
  }
  deleteTab(tabId) {
    let removed = false;
    for (const key of this.#items.keys()) {
      if (String(key).startsWith(`${tabId}:`)) {
        this.#items.delete(key);
        removed = true;
      }
    }
    if (removed) this.#persist();
  }
  valid(tabId, origin, sessionId, now = Date.now()) {
    const item = this.#items.get(tabId);
    return item?.origin === origin && item?.sessionId === sessionId && candidateIsFresh(item, now) ? item : null;
  }
  expire(now = Date.now()) {
    let removed = false;
    for (const [tabId, item] of this.#items) {
      if (now - item.created > SEARCH_WINDOW_SECONDS * 1000) {
        this.#items.delete(tabId);
        removed = true;
      }
    }
    if (removed) this.#persist();
  }
}
