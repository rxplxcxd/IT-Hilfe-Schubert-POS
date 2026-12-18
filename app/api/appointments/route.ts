export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sendEmail } from '@/lib/email';
import { appointmentCustomerHtml, appointmentAdminHtml } from '@/lib/email-templates';
import { readJsonBody, requireApproved } from '@/lib/security/api-guard';
import { singleLine } from '@/lib/security/html';
import {
  berlinDayRange,
  berlinTimeHHMM,
  berlinToday,
  berlinWallTimeToUtc,
  formatDateOnly,
  parseDateOnly,
  weekdayOf,
} from '@/lib/booking/berlin-time';
import {
  ACTIVE_APPOINTMENT_STATUSES,
  checkBookableDate,
  computeAvailableSlots,
  rangesOverlap,
} from '@/lib/booking/availability';
import { validateBookingRequest } from '@/lib/booking/booking-input';
import { decideBookingRate } from '@/lib/booking/rate-limit';

const STATUS_FILTERS = ['OFFEN', 'BESTAETIGT', 'ABGESAGT', 'ERLEDIGT'];
const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * GET
 * - Oeffentlich (?public=true&date=YYYY-MM-DD): freie Zeitfenster eines
 *   Berliner Kalendertages. Liefert nur id, startTime, endTime.
 * - Intern (ohne public): alle Terminanfragen, nur fuer freigegebene Nutzer.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  if (searchParams.get('public') === 'true') {
    try {
      const date = parseDateOnly(searchParams.get('date'));
      if (!date) return NextResponse.json([], { headers: NO_STORE });

      const now = new Date();
      const today = berlinToday(now);
      if (checkBookableDate(date, today) !== 'ok') return NextResponse.json([], { headers: NO_STORE });

      const slots = await prisma.timeSlot.findMany({
        where: { dayOfWeek: weekdayOf(date), active: true },
        orderBy: { startTime: 'asc' },
      });
      const { start, end } = berlinDayRange(date);
      const booked = await prisma.appointment.findMany({
        where: { date: { gte: start, lt: end }, status: { in: [...ACTIVE_APPOINTMENT_STATUSES] } },
        select: { startTime: true, endTime: true },
      });

      const available = computeAvailableSlots(slots, booked, date, today, berlinTimeHHMM(now)).map((s) => ({
        id: s.id,
        startTime: s.startTime,
        endTime: s.endTime,
      }));
      return NextResponse.json(available, { headers: NO_STORE });
    } catch (error: any) {
      console.error('Appointments public GET error:', error?.message);
      return NextResponse.json({ error: 'Zeiten konnten nicht geladen werden.' }, { status: 500 });
    }
  }

  // Interne Terminliste: nur freigegebene Nutzer.
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;

  try {
    const status = searchParams.get('status');
    const where: any = {};
    if (status && status !== 'ALL') {
      if (!STATUS_FILTERS.includes(status)) return NextResponse.json({ error: 'Ungültiger Status' }, { status: 400 });
      where.status = status;
    }
    const appointments = await prisma.appointment.findMany({ where, orderBy: { date: 'asc' } });
    return NextResponse.json(appointments, { headers: NO_STORE });
  } catch (error: any) {
    console.error('Appointments GET error:', error?.message);
    return NextResponse.json({ error: 'Termine konnten nicht geladen werden.' }, { status: 500 });
  }
}

/** POST: Oeffentliche Terminanfrage. */
export async function POST(request: Request) {
  try {
    const body = await readJsonBody(request, 16 * 1024);
    const check = validateBookingRequest(body);
    if (!check.ok) {
      return NextResponse.json({ error: check.error, field: check.field }, { status: 400 });
    }
    const input = check.value;

    const now = new Date();
    const today = berlinToday(now);
    const dateCheck = checkBookableDate(input.date, today);
    if (dateCheck !== 'ok') {
      return NextResponse.json(
        { error: dateCheck === 'past' ? 'Dieses Datum liegt in der Vergangenheit.' : 'Dieses Datum kann noch nicht online gebucht werden.' },
        { status: 400 },
      );
    }

    // Das Zeitfenster muss exakt einem aktiven Fenster dieses Wochentags entsprechen.
    const slot = await prisma.timeSlot.findFirst({
      where: { dayOfWeek: weekdayOf(input.date), active: true, startTime: input.startTime, endTime: input.endTime },
    });
    if (!slot) {
      return NextResponse.json({ error: 'Dieses Zeitfenster wird an diesem Tag nicht angeboten.' }, { status: 400 });
    }
    if (formatDateOnly(input.date) === formatDateOnly(today) && slot.endTime <= berlinTimeHHMM(now)) {
      return NextResponse.json({ error: 'Dieses Zeitfenster ist heute bereits vorbei.' }, { status: 400 });
    }

    // Mengenbegrenzung (Spam-Schutz) anhand vorhandener Anfragen.
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const [samePhone24h, sameEmail24h, all1h, all24h] = await Promise.all([
      prisma.appointment.count({ where: { customerPhone: input.customerPhone, createdAt: { gte: dayAgo } } }),
      input.customerEmail
        ? prisma.appointment.count({
            where: { customerEmail: { equals: input.customerEmail, mode: 'insensitive' }, createdAt: { gte: dayAgo } },
          })
        : Promise.resolve(0),
      prisma.appointment.count({ where: { createdAt: { gte: hourAgo } } }),
      prisma.appointment.count({ where: { createdAt: { gte: dayAgo } } }),
    ]);
    const rate = decideBookingRate({ samePhone24h, sameEmail24h, all1h, all24h });
    if (!rate.ok) return NextResponse.json({ error: rate.error }, { status: 429 });

    const { start, end } = berlinDayRange(input.date);
    const activeOnDay = { date: { gte: start, lt: end }, status: { in: [...ACTIVE_APPOINTMENT_STATUSES] } };
    const taken = await prisma.appointment.findMany({ where: activeOnDay, select: { id: true, startTime: true, endTime: true } });
    if (taken.some((t) => rangesOverlap(slot, t))) {
      return NextResponse.json({ error: 'Dieser Termin ist leider nicht mehr verfügbar' }, { status: 409 });
    }

    // Gespeichert wird wie bisher Mitternacht (Berlin) des gewaehlten Tages.
    const appointmentDate = berlinWallTimeToUtc(input.date, 0, 0);
    const appointment = await prisma.appointment.create({
      data: {
        date: appointmentDate,
        startTime: slot.startTime,
        endTime: slot.endTime,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        customerEmail: input.customerEmail,
        address: input.address,
        description: input.description,
      },
    });

    // Gegenpruefung nach dem Anlegen: Hat eine gleichzeitige Anfrage dasselbe
    // Fenster belegt, nimmt diese Anfrage ihren Datensatz zurueck. So entsteht
    // nie eine Doppelbelegung (schlimmstenfalls eine Ablehnung).
    const competing = await prisma.appointment.findMany({
      where: { ...activeOnDay, id: { not: appointment.id } },
      select: { id: true, startTime: true, endTime: true },
    });
    if (competing.some((t) => rangesOverlap(slot, t))) {
      await prisma.appointment
        .delete({ where: { id: appointment.id } })
        .catch((e: any) => console.error('Rueckgabe der Doppelbuchung fehlgeschlagen:', e?.message));
      return NextResponse.json({ error: 'Dieser Termin wurde gerade vergeben. Bitte wählen Sie ein anderes Zeitfenster.' }, { status: 409 });
    }

    // Automatische E-Mails - Fehler blockieren die Buchung nie.
    try {
      const settings = await prisma.settings.findUnique({ where: { id: 1 } });
      const emailData = {
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        customerEmail: input.customerEmail,
        address: input.address,
        description: input.description,
        date: appointmentDate,
        startTime: slot.startTime,
        endTime: slot.endTime,
        companyName: settings?.companyName || 'IT-Hilfe Schubert',
        ownerName: settings?.ownerName || 'Leon Schubert',
        phone: settings?.phone || '',
      };

      if (input.customerEmail) {
        await sendEmail({
          to: input.customerEmail,
          subject: `Terminanfrage erhalten - ${singleLine(emailData.companyName, 100)}`,
          html: appointmentCustomerHtml(emailData),
          replyTo: settings?.email || undefined,
        }).catch((e) => console.error('Kunden-E-Mail fehlgeschlagen:', e?.message));
      }

      const adminEmail = settings?.email;
      if (adminEmail) {
        await sendEmail({
          to: adminEmail,
          subject: `Neue Terminbuchung: ${singleLine(input.customerName, 80)} am ${appointmentDate.toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' })}`,
          html: appointmentAdminHtml(emailData),
          replyTo: input.customerEmail || undefined,
        }).catch((e) => console.error('Admin-E-Mail fehlgeschlagen:', e?.message));
      }
    } catch (mailErr: any) {
      console.error('E-Mail-Versand uebersprungen:', mailErr?.message);
    }

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error: any) {
    console.error('Appointments POST error:', error?.message);
    return NextResponse.json({ error: 'Die Anfrage konnte nicht gespeichert werden. Bitte rufen Sie uns an.' }, { status: 500 });
  }
}
