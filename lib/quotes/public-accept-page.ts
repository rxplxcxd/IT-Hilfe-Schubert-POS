import { NextResponse } from 'next/server';
import { escapeHtml } from '@/lib/security/html';
import { berlinDateOf, berlinToday, daysBetween } from '@/lib/booking/berlin-time';

/**
 * HTML der oeffentlichen Angebotsseite (/api/quotes/<id>/public-accept).
 *
 * Alle dynamischen Werte werden escaped; die Seite enthaelt kein JavaScript.
 * Die Annahme erfolgt ueber ein normales Formular (POST), damit
 * Link-Vorschauen und Virenscanner, die nur GET aufrufen, nichts ausloesen.
 */

export interface PublicContact {
  companyName?: string | null;
  phone?: string | null;
  email?: string | null;
}

export interface PublicQuoteView {
  id: number;
  quoteNumber: string;
  customerName: string;
  items: { name: string; quantity: number; total: number }[];
  discount: number;
  travelCost: number;
  total: number;
  validUntil: Date | null;
  taxInfo: string;
  companyName: string;
}

const PAGE_CSP = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "img-src 'self' data:",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

export function formatEuro(n: number): string {
  return `${Number(n || 0).toFixed(2).replace('.', ',')} €`;
}

export function formatGermanDate(date: Date): string {
  return date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Berlin' });
}

/** Angebot gilt bis einschliesslich des Gueltigkeitstags (Kalendertag in Berlin). */
export function isQuoteExpired(validUntil: Date | null | undefined, now: Date = new Date()): boolean {
  if (!validUntil) return false;
  const until = new Date(validUntil);
  if (Number.isNaN(until.getTime())) return false;
  return daysBetween(berlinDateOf(until), berlinToday(now)) > 0;
}

export function htmlResponse(content: string, status = 200): NextResponse {
  const html = `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow">
  <title>Angebot - IT-Hilfe Schubert</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #f0f4ff; min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 20px; }
    .card { max-width: 540px; width: 100%; background: white; border-radius: 16px; box-shadow: 0 4px 24px rgba(0,0,0,0.1); padding: 40px 32px; }
    h2 { color: #1e40af; font-size: 22px; margin-bottom: 8px; overflow-wrap: anywhere; }
    .subtitle { color: #64748b; margin-bottom: 24px; font-size: 14px; overflow-wrap: anywhere; }
    table { width: 100%; border-collapse: collapse; margin: 20px 0; }
    th { background: #f1f5f9; padding: 10px 8px; text-align: left; font-size: 13px; color: #475569; }
    th:last-child { text-align: right; }
    td { padding: 10px 8px; border-bottom: 1px solid #f1f5f9; font-size: 14px; overflow-wrap: anywhere; }
    td:last-child { text-align: right; white-space: nowrap; }
    .total-row { font-weight: bold; border-top: 2px solid #1e40af; }
    .total-row td { padding-top: 12px; }
    .tax-info { color: #94a3b8; font-size: 12px; margin: 8px 0 24px; }
    .accept-btn { display: block; width: 100%; padding: 16px; background: #16a34a; color: white; border: none; border-radius: 10px; font-size: 17px; font-weight: 700; cursor: pointer; }
    .accept-btn:hover { background: #15803d; }
    .success { color: #16a34a; }
    .error { color: #dc2626; }
    .info { color: #1e40af; }
    .footer { margin-top: 24px; color: #94a3b8; font-size: 12px; text-align: center; }
    .valid { color: #94a3b8; font-size: 13px; margin-bottom: 20px; }
    .status-msg { text-align: center; padding: 20px 0; }
    .status-msg h3 { font-size: 20px; margin-bottom: 8px; }
    .status-msg p { color: #64748b; font-size: 14px; line-height: 1.6; }
    .contact { margin-top: 16px; }
    .legal { margin-top: 16px; color: #94a3b8; font-size: 12px; text-align: center; }
    .legal a { color: #64748b; }
  </style>
</head>
<body>
  <div class="card">${content}</div>
  <div class="legal"><a href="/impressum">Impressum</a> &middot; <a href="/datenschutz">Datenschutz</a></div>
</body>
</html>`;
  return new NextResponse(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': PAGE_CSP,
    },
  });
}

function contactHtml(contact?: PublicContact | null): string {
  if (!contact) return '';
  const parts: string[] = [];
  const phone = (contact.phone || '').trim();
  const email = (contact.email || '').trim();
  if (phone) parts.push(`Telefon ${escapeHtml(phone)}`);
  if (email) parts.push(`E-Mail ${escapeHtml(email)}`);
  const company = escapeHtml((contact.companyName || '').trim() || 'IT-Hilfe Schubert');
  if (parts.length === 0) return `<p class="contact">${company}</p>`;
  return `<p class="contact">Sie erreichen ${company} unter ${parts.join(' oder ')}.</p>`;
}

export function statusPage(
  kind: 'success' | 'error' | 'info',
  title: string,
  text: string,
  contact?: PublicContact | null,
  status = 200,
): NextResponse {
  const icon = kind === 'success' ? '✅ ' : '';
  return htmlResponse(
    `<div class="status-msg">
      <h3 class="${kind}">${icon}${escapeHtml(title)}</h3>
      <p>${escapeHtml(text)}</p>
      ${contactHtml(contact)}
    </div>`,
    status,
  );
}

export function quotePage(view: PublicQuoteView, token: string): NextResponse {
  const rows = view.items
    .map(
      (i) =>
        `<tr><td>${escapeHtml(i.name)}</td><td style="text-align:center">${escapeHtml(i.quantity)}x</td><td>${escapeHtml(formatEuro(i.total))}</td></tr>`,
    )
    .join('');
  const validUntil = view.validUntil ? formatGermanDate(new Date(view.validUntil)) : '';
  const action = `/api/quotes/${encodeURIComponent(String(view.id))}/public-accept`;

  return htmlResponse(`
      <h2>Angebot ${escapeHtml(view.quoteNumber)}</h2>
      <p class="subtitle">für ${escapeHtml(view.customerName)}</p>

      <table>
        <thead><tr><th>Position</th><th style="text-align:center">Menge</th><th style="text-align:right">Betrag</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot>
          ${view.discount > 0 ? `<tr><td colspan="2" style="text-align:right;color:#64748b">Rabatt:</td><td>-${escapeHtml(formatEuro(view.discount))}</td></tr>` : ''}
          ${view.travelCost > 0 ? `<tr><td colspan="2" style="text-align:right;color:#64748b">Anfahrt:</td><td>${escapeHtml(formatEuro(view.travelCost))}</td></tr>` : ''}
          <tr class="total-row"><td colspan="2" style="text-align:right">Gesamt:</td><td>${escapeHtml(formatEuro(view.total))}</td></tr>
        </tfoot>
      </table>

      <p class="tax-info">${escapeHtml(view.taxInfo)}</p>
      ${validUntil ? `<p class="valid">Gültig bis: ${escapeHtml(validUntil)}</p>` : ''}

      <form method="post" action="${escapeHtml(action)}">
        <input type="hidden" name="t" value="${escapeHtml(token)}">
        <button class="accept-btn" type="submit">✅ Angebot annehmen</button>
      </form>

      <div class="footer"><p>${escapeHtml(view.companyName)}</p></div>
  `);
}
