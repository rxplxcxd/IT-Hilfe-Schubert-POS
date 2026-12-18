export const dynamic = 'force-dynamic';

/**
 * Empfaengt CSP-Verstossmeldungen (Content-Security-Policy-Report-Only).
 *
 * Protokolliert nur eine knappe Zusammenfassung ohne Query-Strings
 * (keine Tokens oder personenbezogenen Daten in den Logs) und antwortet
 * immer mit 204. Groessere Meldungen werden verworfen.
 */

const MAX_BYTES = 8 * 1024;

function stripUrl(value: unknown): string {
  if (typeof value !== 'string' || !value) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) return value.slice(0, 40); // z. B. "inline", "eval"
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'wss:') {
      return `${url.origin}${url.pathname}`.slice(0, 200);
    }
    return url.protocol;
  } catch {
    return '';
  }
}

export async function POST(request: Request) {
  try {
    const length = Number(request.headers.get('content-length') || '0');
    if (length > MAX_BYTES) return new Response(null, { status: 204 });
    const text = await request.text();
    if (text.length > MAX_BYTES) return new Response(null, { status: 204 });
    const parsed = JSON.parse(text);
    const report = parsed?.['csp-report'] ?? (Array.isArray(parsed) ? parsed[0]?.body : parsed?.body) ?? {};
    const summary = {
      directive: String(report['effective-directive'] ?? report.effectiveDirective ?? report['violated-directive'] ?? '').slice(0, 60),
      blocked: stripUrl(report['blocked-uri'] ?? report.blockedURL),
      page: stripUrl(report['document-uri'] ?? report.documentURL),
      source: stripUrl(report['source-file'] ?? report.sourceFile),
    };
    console.warn('[csp-report-only]', JSON.stringify(summary));
  } catch {
    /* ungueltige Meldungen ignorieren */
  }
  return new Response(null, { status: 204 });
}
