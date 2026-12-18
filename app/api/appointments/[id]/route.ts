export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { parseId, readJsonBody, requireApproved } from '@/lib/security/api-guard';

const STATUSES = ['OFFEN', 'BESTAETIGT', 'ABGESAGT', 'ERLEDIGT'];
const NOTES_MAX = 5000;

/**
 * PUT: Status bzw. interne Notiz eines Termins aendern (freigegebene Nutzer).
 * Nur diese beiden Felder sind aenderbar (keine Uebernahme des ganzen Bodys).
 */
export async function PUT(request: Request, { params }: { params: { id: string } }) {
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: 'Ungültige ID' }, { status: 400 });

  const body = await readJsonBody(request, 16 * 1024);
  if (!body) return NextResponse.json({ error: 'Ungültige Anfrage' }, { status: 400 });

  const data: { status?: string; notes?: string } = {};
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) return NextResponse.json({ error: 'Ungültiger Status' }, { status: 400 });
    data.status = body.status;
  }
  if (body.notes !== undefined) {
    if (typeof body.notes !== 'string' || body.notes.length > NOTES_MAX) {
      return NextResponse.json({ error: `Notiz ungültig (max. ${NOTES_MAX} Zeichen)` }, { status: 400 });
    }
    data.notes = body.notes;
  }
  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: 'Keine änderbaren Felder angegeben' }, { status: 400 });
  }

  try {
    const exists = await prisma.appointment.findUnique({ where: { id }, select: { id: true } });
    if (!exists) return NextResponse.json({ error: 'Termin nicht gefunden' }, { status: 404 });
    const appointment = await prisma.appointment.update({ where: { id }, data });
    return NextResponse.json(appointment);
  } catch (error: any) {
    console.error('Appointment PUT error:', error?.message);
    return NextResponse.json({ error: 'Termin konnte nicht gespeichert werden' }, { status: 500 });
  }
}

/** DELETE: Termin loeschen (freigegebene Nutzer, wie bisher in der Terminansicht). */
export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: 'Ungültige ID' }, { status: 400 });

  try {
    const result = await prisma.appointment.deleteMany({ where: { id } });
    if (result.count === 0) return NextResponse.json({ error: 'Termin nicht gefunden' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Appointment DELETE error:', error?.message);
    return NextResponse.json({ error: 'Termin konnte nicht gelöscht werden' }, { status: 500 });
  }
}
