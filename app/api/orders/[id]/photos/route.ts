export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { deleteFile } from '@/lib/s3';
import { canAccessBeleg } from '@/lib/access';
import { parseId, readJsonBody } from '@/lib/security/api-guard';
import { isOwnPublicFileUrl, isPublicUploadPath } from '@/lib/security/storage-path';

const PHOTO_TYPES = ['VORHER', 'NACHHER', 'ARBEIT'];

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const orderId = parseId(params.id);
    if (!orderId) return NextResponse.json({ error: 'Ungültige ID' }, { status: 400 });
    if (!(await canAccessBeleg('order', orderId))) {
      return NextResponse.json({ error: 'Kein Zugriff' }, { status: 403 });
    }
    const body = await readJsonBody(request, 16 * 1024);
    if (!body) return NextResponse.json({ error: 'Ungültige Anfrage' }, { status: 400 });
    // Nur Dateien aus unserem eigenen oeffentlichen Upload-Ordner.
    if (!isOwnPublicFileUrl(body.url, body.filePath)) {
      return NextResponse.json({ error: 'Ungültige Datei' }, { status: 400 });
    }
    const photo = await prisma.orderPhoto.create({
      data: {
        orderId,
        filePath: body.filePath,
        fileUrl: body.url,
        caption: typeof body.caption === 'string' ? body.caption.slice(0, 500) : '',
        photoType: PHOTO_TYPES.includes(body.photoType) ? body.photoType : 'ARBEIT',
        isPublic: true,
      },
    });
    return NextResponse.json(photo, { status: 201 });
  } catch (error: any) {
    console.error('OrderPhoto POST error:', error);
    return NextResponse.json({ error: 'Fehler' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  try {
    const orderId = parseId(params.id);
    if (!orderId) return NextResponse.json({ error: 'Ungültige ID' }, { status: 400 });
    // Erst Zugriffsrecht, dann weitere Eingaben pruefen.
    if (!(await canAccessBeleg('order', orderId))) {
      return NextResponse.json({ error: 'Kein Zugriff' }, { status: 403 });
    }
    const { searchParams } = new URL(request.url);
    const photoId = parseId(searchParams.get('photoId'));
    if (!photoId) return NextResponse.json({ error: 'photoId fehlt' }, { status: 400 });
    // Foto muss zu genau diesem Auftrag gehoeren.
    const photo = await prisma.orderPhoto.findFirst({ where: { id: photoId, orderId } });
    if (!photo) return NextResponse.json({ error: 'Foto nicht gefunden' }, { status: 404 });

    // Speicherdatei nur loeschen, wenn der Pfad im oeffentlichen Upload-Ordner liegt
    // (verhindert das Loeschen fremder/privater Dateien ueber manipulierte Pfade).
    if (photo.filePath && isPublicUploadPath(photo.filePath)) {
      try { await deleteFile(photo.filePath); } catch (e: any) { console.error('Storage delete error:', e?.message); }
    }
    await prisma.orderPhoto.deleteMany({ where: { id: photoId, orderId } });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('OrderPhoto DELETE error:', error?.message);
    return NextResponse.json({ error: 'Fehler' }, { status: 500 });
  }
}
