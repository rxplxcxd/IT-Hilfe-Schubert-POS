export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sendEmail } from '@/lib/email';
import { canAccessBeleg, getBillerSettings } from '@/lib/access';
import { publicAppOrigin } from '@/lib/app-url';
import { parseId } from '@/lib/security/api-guard';
import { escapeHtml, singleLine } from '@/lib/security/html';
import { buildRawHtmlEmail } from '@/lib/security/mime';
import { assertOutboundEmailAllowed, OutboundBlockedError } from '@/lib/security/outbound';
import { createQuoteToken, isSigningConfigured, QUOTE_TOKEN_TTL_SECONDS } from '@/lib/security/signed-token';
import { formatEuro, formatGermanDate } from '@/lib/quotes/public-accept-page';

const DAY_SECONDS = 24 * 60 * 60;
const MAX_TOKEN_TTL_SECONDS = 400 * DAY_SECONDS;

/** Link-Gueltigkeit: mindestens 90 Tage, bei laengerer Angebotsfrist bis kurz danach. */
function tokenTtlSeconds(validUntil: Date | null, nowMs: number): number {
  if (!validUntil) return QUOTE_TOKEN_TTL_SECONDS;
  const untilMs = new Date(validUntil).getTime();
  if (!Number.isFinite(untilMs)) return QUOTE_TOKEN_TTL_SECONDS;
  const needed = Math.ceil((untilMs - nowMs) / 1000) + 2 * DAY_SECONDS;
  return Math.min(MAX_TOKEN_TTL_SECONDS, Math.max(QUOTE_TOKEN_TTL_SECONDS, needed));
}

export async function POST(_request: Request, { params }: { params: { id: string } }) {
  try {
    const quoteId = parseId(params.id);
    if (!quoteId) return NextResponse.json({ error: 'Ungültige ID' }, { status: 400 });
    if (!(await canAccessBeleg('quote', quoteId))) {
      return NextResponse.json({ error: 'Kein Zugriff' }, { status: 403 });
    }
    const quote = await prisma.quote.findUnique({
      where: { id: quoteId },
      include: { items: true, customer: true },
    });
    if (!quote) return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 });
    if (!quote.customer.email) return NextResponse.json({ error: 'Kunde hat keine E-Mail-Adresse' }, { status: 400 });
    if (quote.status !== 'ENTWURF' && quote.status !== 'GESENDET') {
      return NextResponse.json(
        { error: 'Nur Entwürfe und bereits versendete Angebote können (erneut) gesendet werden.' },
        { status: 409 },
      );
    }
    if (!isSigningConfigured()) {
      console.error('Quote send: kein Signaturschluessel (APP_SIGNING_SECRET / SUPABASE_SERVICE_ROLE_KEY) gesetzt');
      return NextResponse.json(
        { error: 'Annahme-Link kann nicht erzeugt werden: Signaturschlüssel fehlt (APP_SIGNING_SECRET).' },
        { status: 500 },
      );
    }

    const settings = await getBillerSettings(quote?.customer?.ownerId);
    const nowMs = Date.now();
    const token = createQuoteToken(quoteId, nowMs, tokenTtlSeconds(quote.validUntil, nowMs));
    const acceptUrl = `${publicAppOrigin()}/api/quotes/${quoteId}/public-accept?t=${encodeURIComponent(token)}`;

    const cell = 'padding:8px;border-bottom:1px solid #eee';
    const itemRows = quote.items
      .map(
        (i) =>
          `<tr><td style="${cell}">${escapeHtml(i.name)}</td><td style="${cell};text-align:center">${escapeHtml(i.quantity)}</td><td style="${cell};text-align:right">${escapeHtml(formatEuro(i.total))}</td></tr>`,
      )
      .join('');

    const customerName = `${quote.customer.firstName ?? ''} ${quote.customer.lastName ?? ''}`.trim();
    const validUntilText = quote.validUntil ? formatGermanDate(new Date(quote.validUntil)) : '14 Tage';

    const emailHtml = `
      <div style="font-family:sans-serif;max-width:600px;margin:0 auto">
        <h2 style="color:#1e40af">Angebot ${escapeHtml(quote.quoteNumber)}</h2>
        <p>Sehr geehrte/r ${escapeHtml(customerName)},</p>
        <p>vielen Dank für Ihr Interesse. Hier ist Ihr Angebot:</p>
        <table style="width:100%;border-collapse:collapse;margin:20px 0">
          <thead><tr style="background:#f1f5f9"><th style="padding:8px;text-align:left">Position</th><th style="padding:8px;text-align:center">Menge</th><th style="padding:8px;text-align:right">Betrag</th></tr></thead>
          <tbody>${itemRows}</tbody>
          <tfoot>
            ${quote.discount > 0 ? `<tr><td colspan="2" style="padding:8px;text-align:right">Rabatt:</td><td style="padding:8px;text-align:right">-${escapeHtml(formatEuro(quote.discount))}</td></tr>` : ''}
            ${quote.travelCost > 0 ? `<tr><td colspan="2" style="padding:8px;text-align:right">Anfahrt:</td><td style="padding:8px;text-align:right">${escapeHtml(formatEuro(quote.travelCost))}</td></tr>` : ''}
            <tr style="font-weight:bold"><td colspan="2" style="padding:8px;text-align:right;border-top:2px solid #1e40af">Gesamt:</td><td style="padding:8px;text-align:right;border-top:2px solid #1e40af">${escapeHtml(formatEuro(quote.total))}</td></tr>
          </tfoot>
        </table>
        <p style="color:#666;font-size:14px">${escapeHtml(settings?.taxInfo || 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.')}</p>
        <div style="margin:30px 0;text-align:center">
          <a href="${escapeHtml(acceptUrl)}" style="display:inline-block;padding:14px 32px;background:#1e40af;color:white;text-decoration:none;border-radius:8px;font-weight:bold;font-size:16px">✅ Angebot annehmen</a>
        </div>
        <p style="color:#999;font-size:12px">Gültig bis: ${escapeHtml(validUntilText)}</p>
        <p>Mit freundlichen Grüßen,<br/>${escapeHtml(settings?.ownerName || 'IT-Hilfe Schubert')}</p>
      </div>
    `;

    const subject = singleLine(`Angebot ${quote.quoteNumber} - ${settings?.companyName || 'IT-Hilfe Schubert'}`, 200);

    // Keine echten Mails aus Vorschau-Umgebungen (wirft OutboundBlockedError).
    assertOutboundEmailAllowed(`quote-send ${quoteId}`);

    // Versand via Gmail (falls verbunden), sonst via Resend
    const gmailToken = await prisma.gmailToken.findUnique({ where: { id: 1 } });
    if (gmailToken?.refreshToken) {
      const { google } = await import('googleapis');
      const appUrl = process.env.NEXT_PUBLIC_APP_URL || '';
      let clientId = process.env.GOOGLE_GMAIL_CLIENT_ID;
      let clientSecret = process.env.GOOGLE_GMAIL_CLIENT_SECRET;
      if (!clientId || !clientSecret) {
        clientId = settings?.googleClientId || '';
        clientSecret = settings?.googleClientSecret || '';
      }
      const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, `${appUrl}/api/gmail/callback`);
      oauth2Client.setCredentials({ refresh_token: gmailToken.refreshToken, access_token: gmailToken.accessToken });

      const raw = buildRawHtmlEmail({ to: quote.customer.email, from: gmailToken.email, subject, html: emailHtml });
      const gmail = google.gmail({ version: 'v1', auth: oauth2Client });
      await gmail.users.messages.send({ userId: 'me', requestBody: { raw } });
    } else {
      await sendEmail({ to: quote.customer.email, subject, html: emailHtml });
    }

    // Nur Entwurf/Versendet -> Versendet (ein zwischenzeitlich angenommenes Angebot bleibt angenommen).
    await prisma.quote.updateMany({
      where: { id: quoteId, status: { in: ['ENTWURF', 'GESENDET'] } },
      data: { status: 'GESENDET', emailSentAt: new Date() },
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    if (error instanceof OutboundBlockedError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error('Quote send error:', error);
    return NextResponse.json({ error: error?.message || 'E-Mail konnte nicht gesendet werden' }, { status: 500 });
  }
}
