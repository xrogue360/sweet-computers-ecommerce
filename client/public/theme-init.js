/* global localStorage, window, document */
// Apply the saved colour theme before first paint to avoid a flash. Kept as a file (not inline)
// so it is allowed by the production Content-Security-Policy (script-src 'self').
try {
  var t = localStorage.getItem('sc-theme');
  if (t === 'dark' || (!t && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.documentElement.classList.add('dark');
  }
} catch {
  // Storage blocked (private mode etc.): fall back to the light theme.
}
