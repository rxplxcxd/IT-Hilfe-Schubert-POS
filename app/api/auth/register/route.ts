export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withRetry } from '@/lib/access';
import { notifyAdminOfNewPendingUser } from '@/lib/notify-admin';
import { readJsonBody, requireSession } from '@/lib/security/api-guard';
import { singleLine } from '@/lib/security/html';

/**
 * Legt nach einer Supabase-Registrierung den Freigabe-Datensatz an.
 * Der erste Nutzer wird Admin (APPROVED), alle weiteren PENDING.
 *
 * Sicherheit:
 * - Die E-Mail-Adresse stammt ausschliesslich aus der Supabase-Sitzung,
 *   nie aus dem Request-Body.
 * - Eingeladene Datensaetze (INVITED) werden hier NICHT freigeschaltet.
 *   Freigeschaltet wird nur ueber den Einladungslink (Token-Pruefung in
 *   /api/auth/accept-invite) oder durch den Administrator.
 *
 * Die DB (Supabase) hat sehr kurze Timeouts; daher withRetry. Schlaegt das
 * Anlegen endgueltig fehl, meldet die Route ok:false/created:false, damit der
 * Client den Nutzer bitten kann, sich einmal anzumelden (selbstheilend).
 */
export async function POST(request: Request) {
  const session = await requireSession();
  if (!session.ok) return session.response;

  try {
    const body = (await readJsonBody(request, 4 * 1024)) || {};
    const email = session.user.email;
    const name = singleLine(body.name || session.user.name || '', 100);

    const { record, isFirst, created } = await withRetry(async () => {
      const existing = await prisma.appUser.findUnique({ where: { email } });
      if (existing) return { record: existing, isFirst: false, created: false };

      const count = await prisma.appUser.count();
      const first = count === 0;
      const max = await prisma.appUser.aggregate({ _max: { employeeNo: true } });
      const nextNo = first ? 1 : (max._max.employeeNo || 0) + 1;

      const createdRecord = await prisma.appUser.create({
        data: {
          email,
          name,
          role: first ? 'ADMIN' : 'EMPLOYEE',
          status: first ? 'APPROVED' : 'PENDING',
          approvedAt: first ? new Date() : null,
          employeeNo: nextNo,
        },
      });
      return { record: createdRecord, isFirst: first, created: true };
    });

    // Admin ueber neue Anfrage informieren (nur bei neu angelegten PENDING-Konten)
    if (created && !isFirst && record.status === 'PENDING') {
      await notifyAdminOfNewPendingUser({ email, name });
    }

    return NextResponse.json({ ok: true, created: true, existing: !created, status: record.status, role: record.role });
  } catch (error: any) {
    console.error('auth/register:', error?.message);
    // created:false signalisiert dem Client, dass der Warte-Datensatz noch fehlt.
    return NextResponse.json({ ok: false, created: false }, { status: 200 });
  }
}
