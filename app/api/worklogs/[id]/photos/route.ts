export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canAccessBeleg } from '@/lib/access';
import { parseId, readJsonBody } from '@/lib/security/api-guard';
import { isOwnPublicFileUrl } from '@/lib/security/storage-path';

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const workLogId = parseId(params.id);
    if (!workLogId) return NextResponse.json({ error: 'Ungültige ID' }, { status: 400 });
    if (!(await canAccessBeleg('workLog', workLogId))) {
      return NextResponse.json({ error: 'Kein Zugriff' }, { status: 403 });
    }
    const body = await readJsonBody(request, 16 * 1024);
    if (!body) return NextResponse.json({ error: 'Ungültige Anfrage' }, { status: 400 });
    // Nur Dateien aus unserem eigenen oeffentlichen Upload-Ordner.
    if (!isOwnPublicFileUrl(body.fileUrl, body.filePath)) {
      return NextResponse.json({ error: 'Ungültige Datei' }, { status: 400 });
    }
    const photo = await prisma.workLogPhoto.create({
      data: {
        workLogId,
        filePath: body.filePath,
        fileUrl: body.fileUrl,
        isPublic: true,
        caption: typeof body.caption === 'string' ? body.caption.slice(0, 500) : '',
      },
    });
    return NextResponse.json(photo, { status: 201 });
  } catch (error: any) {
    console.error('WorkLogPhoto POST error:', error);
    return NextResponse.json({ error: 'Fehler' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  try {
    const workLogId = parseId(params.id);
    if (!workLogId) return NextResponse.json({ error: 'Ungültige ID' }, { status: 400 });
    if (!(await canAccessBeleg('workLog', workLogId))) {
      return NextResponse.json({ error: 'Kein Zugriff' }, { status: 403 });
    }
    const url = new URL(request.url);
    const photoId = parseId(url.searchParams.get('photoId'));
    if (!photoId) return NextResponse.json({ error: 'photoId fehlt' }, { status: 400 });
    // Nur Fotos genau dieses Arbeitsberichts (kein Loeschen fremder Fotos ueber eigene ID).
    const result = await prisma.workLogPhoto.deleteMany({ where: { id: photoId, workLogId } });
    if (result.count === 0) return NextResponse.json({ error: 'Foto nicht gefunden' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('WorkLogPhoto DELETE error:', error);
    return NextResponse.json({ error: 'Fehler' }, { status: 500 });
  }
}
