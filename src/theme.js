// Shared System / Light / Dark theme handling for the popup and the
// standalone authenticator window. The preference itself
// ('system' | 'light' | 'dark') is persisted in chrome.storage.local
// under THEME_STORAGE_KEY, so it survives popup reopens and browser
// restarts and is shared by both windows. 'system' follows
// prefers-color-scheme and reacts to OS theme changes live.
//
// The resolved theme ('light' | 'dark') is exposed as
// document.documentElement.dataset.theme (plus dataset.themePreference
// for the raw choice), which popup.css keys its CSS variables off.
// A localStorage mirror (THEME_LOCAL_KEY) lets theme-init.js resolve
// the theme synchronously before first paint; chrome.storage.local
// stays the authoritative store.

export const THEME_STORAGE_KEY = 'theme';
export const THEME_LOCAL_KEY = 'codesnap-theme';
export const THEME_PREFERENCES = Object.freeze(['system', 'light', 'dark']);
export const DEFAULT_THEME_PREFERENCE = 'system';

export function normalizeThemePreference(value) {
  return THEME_PREFERENCES.includes(value) ? value : DEFAULT_THEME_PREFERENCE;
}

export function resolveTheme(preference, systemDark) {
  const pref = normalizeThemePreference(preference);
  if (pref === 'dark') return 'dark';
  if (pref === 'light') return 'light';
  return systemDark ? 'dark' : 'light';
}

function readLocalPreference(win) {
  try {
    const saved = win?.localStorage?.getItem?.(THEME_LOCAL_KEY);
    return THEME_PREFERENCES.includes(saved) ? saved : null;
  } catch {
    return null;
  }
}

function writeLocalPreference(win, preference) {
  try {
    win?.localStorage?.setItem?.(THEME_LOCAL_KEY, preference);
  } catch {
    // localStorage is only a pre-paint mirror; storage.local is authoritative.
  }
}

export function applyTheme(doc, preference, systemDark) {
  const root = doc?.documentElement;
  if (!root) return resolveTheme(preference, systemDark);
  const pref = normalizeThemePreference(preference);
  const resolved = resolveTheme(pref, systemDark);
  root.dataset.theme = resolved;
  root.dataset.themePreference = pref;
  try {
    if (root.style) root.style.colorScheme = resolved;
  } catch {
    // Inline color-scheme is a progressive enhancement for native controls.
  }
  return resolved;
}

const handlesByDocument = new WeakMap();

export function initTheme(options = {}) {
  const doc = options.doc || globalThis.document;
  if (!doc) {
    return {
      ready: Promise.resolve(DEFAULT_THEME_PREFERENCE),
      getPreference: () => DEFAULT_THEME_PREFERENCE,
      getResolvedTheme: () => 'light',
      setPreference: async () => DEFAULT_THEME_PREFERENCE,
      bindSelect: () => () => {},
      destroy: () => {}
    };
  }
  const existing = handlesByDocument.get(doc);
  if (existing) {
    for (const select of options.selects || []) existing.bindSelect(select);
    return existing;
  }

  const win = options.win || doc.defaultView || globalThis.window || globalThis;
  const chromeApi = options.chromeApi || globalThis.chrome;
  const storage = chromeApi?.storage;
  const root = doc.documentElement;

  let media = null;
  try {
    media = typeof win?.matchMedia === 'function' ? win.matchMedia('(prefers-color-scheme: dark)') : null;
  } catch {
    media = null;
  }

  let preference = normalizeThemePreference(
    root?.dataset?.themePreference || readLocalPreference(win) || DEFAULT_THEME_PREFERENCE
  );
  let resolved = resolveTheme(preference, Boolean(media?.matches));
  const boundSelects = new WeakSet();
  const selectCleanups = new Set();
  let destroyed = false;

  function syncSelects() {
    for (const cleanup of selectCleanups) {
      if (cleanup.select && cleanup.select.value !== preference) cleanup.select.value = preference;
    }
  }

  function apply() {
    resolved = applyTheme(doc, preference, Boolean(media?.matches));
    writeLocalPreference(win, preference);
    syncSelects();
    return resolved;
  }

  function onMediaChange() {
    if (preference === 'system') apply();
  }

  function onStorageChanged(changes, areaName) {
    if (destroyed || (areaName && areaName !== 'local')) return;
    const change = changes?.[THEME_STORAGE_KEY];
    if (!change || !('newValue' in change)) return;
    preference = normalizeThemePreference(change.newValue);
    apply();
  }

  const handle = {
    ready: null,
    getPreference: () => preference,
    getResolvedTheme: () => resolved,
    async setPreference(next) {
      preference = normalizeThemePreference(next);
      apply();
      try {
        await storage?.local?.set?.({ [THEME_STORAGE_KEY]: preference });
      } catch {
        // Keep the applied theme even if persistence is unavailable (tests, restricted pages).
      }
      return preference;
    },
    bindSelect(select) {
      if (!select || boundSelects.has(select)) return () => {};
      boundSelects.add(select);
      try { select.value = preference; } catch { /* ignore detached selects */ }
      const onChange = () => { void handle.setPreference(select.value); };
      select.addEventListener?.('change', onChange);
      const cleanup = () => {
        select.removeEventListener?.('change', onChange);
        selectCleanups.delete(cleanup);
      };
      cleanup.select = select;
      selectCleanups.add(cleanup);
      return cleanup;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      try {
        if (typeof media?.removeEventListener === 'function') media.removeEventListener('change', onMediaChange);
        else media?.removeListener?.(onMediaChange);
      } catch { /* ignore */ }
      try { storage?.onChanged?.removeListener?.(onStorageChanged); } catch { /* ignore */ }
      for (const cleanup of [...selectCleanups]) cleanup();
      if (handlesByDocument.get(doc) === handle) handlesByDocument.delete(doc);
    }
  };

  apply();
  for (const select of options.selects || []) handle.bindSelect(select);

  try {
    if (typeof media?.addEventListener === 'function') media.addEventListener('change', onMediaChange);
    else media?.addListener?.(onMediaChange);
  } catch { /* ignore */ }
  try { storage?.onChanged?.addListener?.(onStorageChanged); } catch { /* ignore */ }

  handle.ready = (async () => {
    try {
      const stored = await storage?.local?.get?.(THEME_STORAGE_KEY);
      const saved = stored?.[THEME_STORAGE_KEY];
      // Only an explicitly stored value overrides the local mirror/theme-init guess.
      if (saved !== undefined && saved !== null) {
        preference = normalizeThemePreference(saved);
        apply();
      }
    } catch {
      // Fall back to the pre-paint applied preference (system by default).
    }
    return preference;
  })();

  handlesByDocument.set(doc, handle);
  return handle;
}
