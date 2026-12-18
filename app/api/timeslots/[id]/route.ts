export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { parseId, requireApproved } from '@/lib/security/api-guard';

// DELETE: Zeitfenster deaktivieren (freigegebene Nutzer, wie bisher).
export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: 'Ungültige ID' }, { status: 400 });

  try {
    const result = await prisma.timeSlot.updateMany({ where: { id }, data: { active: false } });
    if (result.count === 0) return NextResponse.json({ error: 'Zeitfenster nicht gefunden' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Timeslot DELETE error:', error?.message);
    return NextResponse.json({ error: 'Zeitfenster konnte nicht entfernt werden' }, { status: 500 });
  }
}
