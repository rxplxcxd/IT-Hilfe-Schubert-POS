/**
 * HTML-Escaping und sichere URLs fuer serverseitig gebaute HTML-Texte
 * (E-Mail-Vorlagen, oeffentliche Angebotsseite).
 *
 * Bewusst ohne Node-spezifische Importe, damit die Funktionen auch in
 * Client-Komponenten verwendet werden koennen.
 */

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;',
};

/** Escaped Text fuer HTML-Inhalt und Attributwerte (in Anfuehrungszeichen). */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"'`]/g, (ch) => HTML_ESCAPES[ch] ?? ch);
}

/** Escaped mehrzeiligen Text und wandelt Zeilenumbrueche in <br> um. */
export function escapeMultiline(value: unknown): string {
  return escapeHtml(value).replace(/\r\n|\r|\n/g, '<br>');
}

/**
 * Liefert die URL nur zurueck, wenn sie http(s) ist (sonst ''), damit
 * keine javascript:-, data:- oder vbscript:-Links entstehen koennen.
 */
export function safeHttpUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const raw = value.trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    return url.toString();
  } catch {
    return '';
  }
}

/** Entfernt Steuerzeichen (inkl. Zeilenumbrueche) aus einzeiligen Werten. */
export function singleLine(value: unknown, maxLength = 500): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}
