import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readJsonBody, requireApproved } from '@/lib/security/api-guard';

export const dynamic = 'force-dynamic';

/**
 * Persoenliche Konfiguration des Start-Hero-Widgets ("Guten Tag"-Streifen).
 * Jeder Mitarbeiter kann seine eigenen Module waehlen & sortieren.
 * Gespeichert als JSON-String in AppUser.dashboardConfig.
 */
export async function GET() {
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;
  const { access } = guard;
  try {
    const user = await prisma.appUser.findUnique({
      where: { id: access.id },
      select: { dashboardConfig: true },
    });
    let config: any = null;
    if (user?.dashboardConfig && user.dashboardConfig.trim().length > 0) {
      try { config = JSON.parse(user.dashboardConfig); } catch { config = null; }
    }
    return NextResponse.json({ config });
  } catch (e) {
    console.error('[profile/widget] GET Fehler:', (e as any)?.message);
    return NextResponse.json({ config: null });
  }
}

export async function PUT(request: Request) {
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;
  const { access } = guard;
  try {
    const body = await readJsonBody(request, 64 * 1024);
    if (!body) return NextResponse.json({ error: 'Ungültige Anfrage' }, { status: 400 });
    const config = body?.config ?? null;
    // Defensive: nur ein kompaktes, valides Objekt speichern.
    const serialized = config ? JSON.stringify(config).slice(0, 4000) : '';
    await prisma.appUser.update({
      where: { id: access.id },
      data: { dashboardConfig: serialized },
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[profile/widget] PUT Fehler:', (e as any)?.message);
    return NextResponse.json({ error: 'Fehler' }, { status: 500 });
  }
}
