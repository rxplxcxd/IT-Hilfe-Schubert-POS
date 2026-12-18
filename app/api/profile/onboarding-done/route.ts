import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireApproved } from '@/lib/security/api-guard';

export const dynamic = 'force-dynamic';

/**
 * Markiert das Onboarding des aktuellen Nutzers als abgeschlossen,
 * damit die Tour kein zweites Mal startet.
 */
export async function POST() {
  // Nur freigegebene Konten (die Tour laeuft nur in der App-Oberflaeche).
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;
  const { access } = guard;

  try {
    await prisma.appUser.update({
      where: { id: access.id },
      data: { onboardingDone: true },
    });

    return NextResponse.json({ ok: true });
  } catch (e: any) {
    console.error('[profile/onboarding-done] Fehler:', e?.message);
    return NextResponse.json({ error: 'server_error' }, { status: 500 });
  }
}
