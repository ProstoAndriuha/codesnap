// Pre-paint theme bootstrap for popup.html / authenticator.html.
// Runs as a classic script before popup.css is applied so an explicit
// Light/Dark choice (mirrored to localStorage by theme.js) does not flash
// the wrong theme on reopen. chrome.storage.local stays authoritative;
// theme.js reconciles this guess as soon as it loads. Keep in sync with
// the preference/resolution rules in theme.js.
(function () {
  try {
    var preference = 'system';
    try {
      var saved = window.localStorage.getItem('codesnap-theme');
      if (saved === 'light' || saved === 'dark' || saved === 'system') preference = saved;
    } catch (e) { /* localStorage unavailable: default to system */ }
    var systemDark = false;
    try {
      systemDark = Boolean(window.matchMedia('(prefers-color-scheme: dark)').matches);
    } catch (e) { /* matchMedia unavailable: default to light */ }
    var resolved = preference === 'dark' || (preference === 'system' && systemDark) ? 'dark' : 'light';
    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.themePreference = preference;
    document.documentElement.style.colorScheme = resolved;
  } catch (e) { /* CSS prefers-color-scheme fallback still applies */ }
})();
