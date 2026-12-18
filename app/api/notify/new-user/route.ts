export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireSession } from '@/lib/security/api-guard';
import { notifyAdminOfNewPendingUser } from '@/lib/notify-admin';

/**
 * POST: Benachrichtigt den Inhaber ueber das EIGENE, noch nicht freigegebene
 * Konto des angemeldeten Nutzers. Inhalte (Name, E-Mail) stammen aus Sitzung
 * und Datenbank, nie aus dem Request-Body. Best-effort, blockiert nie.
 * (Derzeit von keiner Oberflaeche aufgerufen; benachrichtigt wird beim Anlegen
 * des Warte-Datensatzes in /api/auth/register bzw. lib/access.ts.)
 */
export async function POST() {
  const session = await requireSession();
  if (!session.ok) return session.response;

  try {
    const me = await prisma.appUser.findUnique({ where: { email: session.user.email } });
    if (!me || me.status !== 'PENDING') {
      return NextResponse.json({ ok: false }, { status: 200 });
    }

    await notifyAdminOfNewPendingUser({ email: me.email, name: me.name });

    return NextResponse.json({ ok: true });
  } catch (error: any) {
    console.error('notify/new-user:', error?.message);
    return NextResponse.json({ ok: false }, { status: 200 });
  }
}
