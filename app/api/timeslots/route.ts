export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readJsonBody, requireApproved } from '@/lib/security/api-guard';
import { isValidTime } from '@/lib/booking/berlin-time';

// GET: Aktive Zeitfenster (oeffentlich, fuer die Buchungsseite). Nur Planungsdaten.
export async function GET() {
  try {
    const slots = await prisma.timeSlot.findMany({
      where: { active: true },
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
      select: { id: true, dayOfWeek: true, startTime: true, endTime: true },
    });
    return NextResponse.json(slots, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: any) {
    console.error('Timeslots GET error:', error?.message);
    return NextResponse.json({ error: 'Zeitfenster konnten nicht geladen werden' }, { status: 500 });
  }
}

// POST: Neues Zeitfenster (freigegebene Nutzer, wie bisher in der Terminansicht).
export async function POST(request: Request) {
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;

  const body = await readJsonBody(request, 4 * 1024);
  const dayOfWeek = Number(body?.dayOfWeek);
  if (!body || !Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
    return NextResponse.json({ error: 'Ungültiger Wochentag' }, { status: 400 });
  }
  if (!isValidTime(body.startTime) || !isValidTime(body.endTime) || body.startTime >= body.endTime) {
    return NextResponse.json({ error: 'Ungültige Uhrzeit (Format HH:MM, Beginn vor Ende)' }, { status: 400 });
  }

  try {
    const slot = await prisma.timeSlot.create({
      data: { dayOfWeek, startTime: body.startTime, endTime: body.endTime },
    });
    return NextResponse.json(slot, { status: 201 });
  } catch (error: any) {
    console.error('Timeslots POST error:', error?.message);
    return NextResponse.json({ error: 'Zeitfenster konnte nicht angelegt werden' }, { status: 500 });
  }
}
