/**
 * Oeffentliche Basis-URL fuer Links in E-Mails (z. B. Angebotsannahme).
 * Nimmt NEXT_PUBLIC_APP_URL, wenn sie eine gueltige https-URL ist
 * (http nur fuer localhost); sonst die feste Produktionsdomain.
 */
export const DEFAULT_PUBLIC_ORIGIN = 'https://www.ithilfeschubert.xyz';

export function publicAppOrigin(): string {
  const raw = (process.env.NEXT_PUBLIC_APP_URL || '').trim();
  if (raw) {
    try {
      const url = new URL(raw);
      if (url.protocol === 'https:' || (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1'))) {
        return url.origin;
      }
    } catch {
      /* ungueltig -> Fallback */
    }
  }
  return DEFAULT_PUBLIC_ORIGIN;
}
