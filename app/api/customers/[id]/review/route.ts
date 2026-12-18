export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { google } from 'googleapis';
import { sendEmail } from '@/lib/email';
import { canAccessCustomer } from '@/lib/access';
import { parseId } from '@/lib/security/api-guard';
import { escapeHtml, singleLine } from '@/lib/security/html';
import { buildRawHtmlEmail } from '@/lib/security/mime';
import { assertOutboundEmailAllowed, OutboundBlockedError } from '@/lib/security/outbound';

export async function POST(_request: Request, { params }: { params: { id: string } }) {
  try {
    const customerId = parseId(params.id);
    if (!customerId) return NextResponse.json({ error: 'Ungültige ID' }, { status: 400 });
    if (!(await canAccessCustomer(customerId))) {
      return NextResponse.json({ error: 'Kein Zugriff' }, { status: 403 });
    }
    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) return NextResponse.json({ error: 'Kunde nicht gefunden' }, { status: 404 });
    if (!customer.email) return NextResponse.json({ error: 'Kunde hat keine E-Mail' }, { status: 400 });

    const settings = await prisma.settings.findUnique({ where: { id: 1 } });
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || '';
    const reviewLink = 'https://share.google/lsyLcuZ4x45ih4tJ6';
    const companyName = settings?.companyName || 'IT-Hilfe Schubert';

    const emailHtml = `
      <div style="font-family:sans-serif;max-width:500px;margin:0 auto;text-align:center">
        <h2 style="color:#1e40af">${escapeHtml(companyName)}</h2>
        <p>Liebe/r ${escapeHtml(`${customer.firstName ?? ''} ${customer.lastName ?? ''}`.trim())},</p>
        <p>vielen Dank, dass Sie unseren Service in Anspruch genommen haben!</p>
        <p>Wir würden uns sehr über eine kurze Bewertung freuen. Ihr Feedback hilft uns, unseren Service stetig zu verbessern.</p>
        <div style="margin:30px 0">
          <a href="${escapeHtml(reviewLink)}" style="display:inline-block;padding:14px 32px;background:#f59e0b;color:white;text-decoration:none;border-radius:8px;font-weight:bold;font-size:16px">⭐ Jetzt bewerten</a>
        </div>
        <p style="color:#999;font-size:13px">Vielen Dank für Ihr Vertrauen!</p>
        <p>Mit freundlichen Grüßen,<br/><strong>${escapeHtml(settings?.ownerName || 'Leon Schubert')}</strong><br/>${escapeHtml(companyName)}</p>
      </div>
    `;

    const subject = singleLine(`Ihre Meinung zählt! - ${companyName}`, 200);

    // Keine echten Mails aus Vorschau-Umgebungen (wirft OutboundBlockedError).
    assertOutboundEmailAllowed(`review ${customerId}`);

    // Versand via Gmail (falls verbunden), sonst via Resend
    const gmailToken = await prisma.gmailToken.findUnique({ where: { id: 1 } });
    if (gmailToken?.refreshToken) {
      let clientId = process.env.GOOGLE_GMAIL_CLIENT_ID;
      let clientSecret = process.env.GOOGLE_GMAIL_CLIENT_SECRET;
      if (!clientId || !clientSecret) {
        clientId = settings?.googleClientId || '';
        clientSecret = settings?.googleClientSecret || '';
      }
      const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, `${appUrl}/api/gmail/callback`);
      oauth2Client.setCredentials({ refresh_token: gmailToken.refreshToken, access_token: gmailToken.accessToken });

      const raw = buildRawHtmlEmail({ to: customer.email, from: gmailToken.email, subject, html: emailHtml });
      const gmail = google.gmail({ version: 'v1', auth: oauth2Client });
      await gmail.users.messages.send({ userId: 'me', requestBody: { raw } });
    } else {
      await sendEmail({ to: customer.email, subject, html: emailHtml });
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    if (error instanceof OutboundBlockedError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error('Review email error:', error);
    return NextResponse.json({ error: error?.message || 'E-Mail konnte nicht gesendet werden' }, { status: 500 });
  }
}
