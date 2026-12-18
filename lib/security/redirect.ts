/**
 * Erlaubt nach dem Login nur Weiterleitungen auf interne, relative Pfade.
 * Verhindert Open Redirects wie ?redirect=https://boese.example oder //boese.example.
 * Ohne Node-Importe (wird in der Login-Seite im Browser verwendet).
 */
export function safeRedirectPath(value: string | null | undefined, fallback = '/'): string {
  if (typeof value !== 'string') return fallback;
  const v = value.trim();
  if (!v.startsWith('/')) return fallback;
  // "//host", "/\host" und Steuerzeichen ausschliessen.
  if (v.startsWith('//') || v.startsWith('/\\') || /[\u0000-\u001f\\]/.test(v)) return fallback;
  // Kein erneutes Weiterleiten auf die Anmeldeseiten selbst.
  if (/^\/(login|register)(\/|\?|#|$)/.test(v)) return fallback;
  try {
    const url = new URL(v, 'https://intern.invalid');
    if (url.origin !== 'https://intern.invalid') return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
