export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canAccessCustomer, getAccessForCurrentUser } from '@/lib/access';
import { getNextTicketNumber } from '@/lib/case-number';
import { sendEmail } from '@/lib/email';
import { newTicketAdminHtml } from '@/lib/email-templates';
import { readJsonBody } from '@/lib/security/api-guard';
import { singleLine } from '@/lib/security/html';
import { sanitizeAttachments } from '@/lib/security/storage-path';

// GET: Admin sieht alle Tickets, Mitarbeiter nur eigene.
export async function GET() {
  try {
    const access = await getAccessForCurrentUser();
    if (!access || access.status !== 'APPROVED') {
      return NextResponse.json([], { status: 403 });
    }
    const isAdmin = access.role === 'ADMIN';
    const tickets = await prisma.ticket.findMany({
      where: isAdmin ? {} : { createdById: access.id },
      orderBy: { updatedAt: 'desc' },
      include: {
        attachments: true,
        customer: { select: { id: true, firstName: true, lastName: true } },
        _count: { select: { messages: true } },
      },
    });
    return NextResponse.json(tickets ?? []);
  } catch (error: any) {
    console.error('Tickets GET error:', error);
    return NextResponse.json([], { status: 500 });
  }
}

// POST: Mitarbeiter oder Admin erstellt ein Ticket (mit optionalen Anhaengen).
export async function POST(request: Request) {
  try {
    const access = await getAccessForCurrentUser();
    if (!access || access.status !== 'APPROVED') {
      return NextResponse.json({ error: 'Nicht freigegeben' }, { status: 403 });
    }
    const data = await readJsonBody(request, 256 * 1024);
    if (!data) return NextResponse.json({ error: 'Ungültige Anfrage' }, { status: 400 });
    const subject = typeof data.subject === 'string' ? singleLine(data.subject, 1000) : '';
    if (!subject) {
      return NextResponse.json({ error: 'Betreff fehlt' }, { status: 400 });
    }
    if (subject.length > 300) {
      return NextResponse.json({ error: 'Betreff zu lang (max. 300 Zeichen)' }, { status: 400 });
    }
    const priority = ['NIEDRIG', 'NORMAL', 'HOCH'].includes(data?.priority) ? data.priority : 'NORMAL';
    const ALLOWED_CATEGORIES = ['HARDWARE', 'SOFTWARE', 'NETZWERK', 'ABRECHNUNG', 'KUNDE', 'TERMIN', 'ZUGANG', 'APP', 'MATERIAL', 'SONSTIGES'];
    const category = ALLOWED_CATEGORIES.includes(data?.category) ? data.category : 'SONSTIGES';
    const description = typeof data.description === 'string' ? data.description.trim() : '';
    if (description.length > 20000) {
      return NextResponse.json({ error: 'Beschreibung zu lang' }, { status: 400 });
    }
    // Nur Anhaenge aus dem eigenen Upload-Speicher (keine fremden Links/Pfade).
    const attachments = sanitizeAttachments(data.attachments);
    if (!attachments) {
      return NextResponse.json({ error: 'Ungültige Anhänge' }, { status: 400 });
    }
    // Optionale Verknuepfung zu einem Kunden.
    let customerId: number | null = null;
    if (data?.customerId !== undefined && data?.customerId !== null && data?.customerId !== '') {
      const cid = parseInt(String(data.customerId));
      if (!isNaN(cid) && cid > 0) customerId = cid;
    }
    // Mitarbeiter duerfen nur eigene Kunden verknuepfen.
    if (customerId !== null && !(await canAccessCustomer(customerId))) {
      return NextResponse.json({ error: 'Kein Zugriff auf diesen Kunden' }, { status: 403 });
    }
    // Optionale Frist (Deadline). Wird als ISO-String erwartet.
    let dueDate: Date | null = null;
    if (data?.dueDate) {
      const d = new Date(data.dueDate);
      if (!isNaN(d.getTime())) dueDate = d;
    }

    const ticketNumber = await getNextTicketNumber();
    const isAdmin = access.role === 'ADMIN';

    const ticket = await prisma.ticket.create({
      data: {
        ticketNumber,
        subject,
        description,
        priority,
        category,
        status: 'OFFEN',
        dueDate,
        customerId,
        createdById: access.id,
        createdByName: access.name || access.email,
        createdByNo: access.employeeNo,
        // Vom Mitarbeiter erstellt -> Admin hat ungelesen. Vom Admin -> keiner.
        adminUnread: !isAdmin,
        employeeUnread: false,
        attachments: {
          create: attachments.map((a) => ({
            url: a.url,
            filePath: a.filePath,
            kind: a.kind,
            caption: a.caption,
          })),
        },
      },
      include: { attachments: true, customer: { select: { id: true, firstName: true, lastName: true } } },
    });

    // Benachrichtigung an den Admin (nur wenn vom Mitarbeiter erstellt).
    if (!isAdmin) {
      try {
        const settings = await prisma.settings.findUnique({ where: { id: 1 } });
        const adminEmail = settings?.email;
        if (adminEmail) {
          await sendEmail({
            to: adminEmail,
            subject: singleLine(`Neues Support-Ticket ${ticketNumber}: ${subject}`, 300),
            html: newTicketAdminHtml({
              ticketNumber,
              subject,
              employeeName: access.name || access.email,
              priority,
              description,
            }),
            replyTo: access.email || undefined,
          });
        }
      } catch (mailErr: any) {
        console.error('Ticket-Admin-E-Mail fehlgeschlagen:', mailErr?.message);
      }
    }

    return NextResponse.json(ticket, { status: 201 });
  } catch (error: any) {
    console.error('Ticket create error:', error);
    return NextResponse.json({ error: 'Fehler beim Anlegen' }, { status: 500 });
  }
}
