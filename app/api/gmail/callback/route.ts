export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { google } from 'googleapis';
import { prisma } from '@/lib/prisma';
import { getAccessForCurrentUser } from '@/lib/access';
import { buildOAuthClient, getAppOrigin } from '@/lib/gmail';
import { verifyOAuthState } from '@/lib/security/signed-token';

function appBase() {
  return getAppOrigin();
}

export async function GET(request: Request) {
  const base = appBase();
  try {
    const url = new URL(request.url);
    const code = url.searchParams.get('code');
    if (!code) {
      return NextResponse.redirect(base + '/?gmail_error=no_code');
    }

    // Aktuellen Mitarbeiter ausschliesslich ueber die Session ermitteln (das
    // Session-Cookie wird beim Redirect zurueck auf unsere Domain mitgeschickt).
    // Der state muss von unserem Server fuer genau diesen Nutzer signiert sein
    // (Schutz gegen untergeschobene Google-Konten / OAuth-CSRF).
    const access = await getAccessForCurrentUser();
    if (!access || access.status !== 'APPROVED') {
      return NextResponse.redirect(base + '/?gmail_error=no_user');
    }
    if (!verifyOAuthState(url.searchParams.get('state'), access.id)) {
      return NextResponse.redirect(base + '/?gmail_error=invalid_state');
    }
    const userId = access.id;

    const oauth2Client = await buildOAuthClient();
    if (!oauth2Client) {
      return NextResponse.redirect(base + '/?gmail_error=not_configured');
    }

    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);

    // E-Mail-Adresse des verbundenen Kontos abrufen.
    const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
    const userInfo = await oauth2.userinfo.get();

    // WICHTIG: refreshToken NUR ueberschreiben, wenn Google wirklich eines
    // mitschickt. Sonst wuerde ein leerer Wert ein gueltiges Token loeschen
    // und die Verbindung waere sofort wieder kaputt.
    const updateData: any = {
      accessToken: tokens.access_token || '',
      expiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
      email: userInfo.data.email || '',
    };
    if (tokens.refresh_token) updateData.refreshToken = tokens.refresh_token;

    await prisma.gmailToken.upsert({
      where: { userId },
      update: updateData,
      create: {
        userId,
        accessToken: tokens.access_token || '',
        refreshToken: tokens.refresh_token || '',
        expiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
        email: userInfo.data.email || '',
      },
    });

    return NextResponse.redirect(base + '/?gmail_connected=true');
  } catch (error: any) {
    console.error('Gmail callback error:', error);
    const detail = encodeURIComponent((error?.message || 'auth_failed').slice(0, 120));
    return NextResponse.redirect(base + '/?gmail_error=' + detail);
  }
}
