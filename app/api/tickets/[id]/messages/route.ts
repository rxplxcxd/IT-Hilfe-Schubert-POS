export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAccessForCurrentUser } from '@/lib/access';
import { sendEmail } from '@/lib/email';
import { ticketReplyHtml } from '@/lib/email-templates';
import { parseId, readJsonBody } from '@/lib/security/api-guard';
import { singleLine } from '@/lib/security/html';
import { sanitizeAttachments } from '@/lib/security/storage-path';

// POST: Neue Nachricht in einem Ticket (Admin oder Ersteller).
export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const access = await getAccessForCurrentUser();
    if (!access || access.status !== 'APPROVED') {
      return NextResponse.json({ error: 'Nicht freigegeben' }, { status: 403 });
    }
    const id = parseId(params.id);
    if (!id) return NextResponse.json({ error: 'Ungültige ID' }, { status: 400 });

    const ticket = await prisma.ticket.findUnique({ where: { id } });
    if (!ticket) return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 });

    const isAdmin = access.role === 'ADMIN';
    if (!isAdmin && ticket.createdById !== access.id) {
      return NextResponse.json({ error: 'Kein Zugriff' }, { status: 403 });
    }

    const data = await readJsonBody(request, 256 * 1024);
    if (!data) return NextResponse.json({ error: 'Ungültige Anfrage' }, { status: 400 });
    const body = typeof data.body === 'string' ? data.body.trim() : '';
    if (body.length > 20000) {
      return NextResponse.json({ error: 'Nachricht zu lang' }, { status: 400 });
    }
    // Nur Anhaenge aus dem eigenen Upload-Speicher (keine fremden Links/Pfade).
    const attachments = sanitizeAttachments(data.attachments);
    if (!attachments) {
      return NextResponse.json({ error: 'Ungültige Anhänge' }, { status: 400 });
    }
    if (!body && attachments.length === 0) {
      return NextResponse.json({ error: 'Nachricht fehlt' }, { status: 400 });
    }

    const message = await prisma.ticketMessage.create({
      data: {
        ticketId: id,
        authorId: access.id,
        authorName: access.name || access.email,
        authorRole: isAdmin ? 'ADMIN' : 'EMPLOYEE',
        body,
        attachments: JSON.stringify(attachments),
      },
    });

    // Ungelesen-Markierung fuer die Gegenseite setzen + updatedAt anheben.
    await prisma.ticket.update({
      where: { id },
      data: isAdmin ? { employeeUnread: true } : { adminUnread: true },
    });

    // E-Mail an die Gegenseite.
    try {
      let toEmail: string | undefined;
      if (isAdmin) {
        const creator = await prisma.appUser.findUnique({ where: { id: ticket.createdById } });
        toEmail = creator?.email;
      } else {
        const settings = await prisma.settings.findUnique({ where: { id: 1 } });
        toEmail = settings?.email || undefined;
      }
      if (toEmail) {
        await sendEmail({
          to: toEmail,
          subject: singleLine(`Neue Antwort - Ticket ${ticket.ticketNumber}: ${ticket.subject}`, 300),
          html: ticketReplyHtml({
            ticketNumber: ticket.ticketNumber,
            subject: ticket.subject,
            authorName: access.name || access.email,
            body: body || (attachments.length ? `[${attachments.length} Anhang/Anhaenge]` : ''),
          }),
          replyTo: access.email || undefined,
        });
      }
    } catch (mailErr: any) {
      console.error('Ticket-Antwort-E-Mail fehlgeschlagen:', mailErr?.message);
    }

    return NextResponse.json(message, { status: 201 });
  } catch (error: any) {
    console.error('Ticket message error:', error);
    return NextResponse.json({ error: 'Fehler beim Senden' }, { status: 500 });
  }
}
