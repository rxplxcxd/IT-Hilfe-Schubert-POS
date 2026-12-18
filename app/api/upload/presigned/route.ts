export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { generatePresignedUploadUrl } from '@/lib/s3';
import { readJsonBody, requireAdmin, requireApproved } from '@/lib/security/api-guard';
import { hasBlockedContentType, hasBlockedExtension } from '@/lib/security/storage-path';

/**
 * POST: Signierte Upload-URL erzeugen.
 * - oeffentliche Uploads (Fotos, Logo, Ticket-Anhaenge): freigegebene Nutzer
 * - private Uploads (Personalakte): nur Administratoren
 * - keine Dateitypen, die ein Browser als Webseite/Skript ausfuehrt
 */
export async function POST(request: Request) {
  const body = await readJsonBody(request, 8 * 1024);
  if (!body) return NextResponse.json({ error: 'Ungültige Anfrage' }, { status: 400 });

  const isPublic = body.isPublic === true;
  const guard = isPublic ? await requireApproved() : await requireAdmin();
  if (!guard.ok) return guard.response;

  const fileName = typeof body.fileName === 'string' && body.fileName.trim() ? body.fileName.trim().slice(0, 200) : 'file';
  const contentType = typeof body.contentType === 'string' && body.contentType ? body.contentType.slice(0, 200) : 'application/octet-stream';
  if (hasBlockedExtension(fileName) || hasBlockedContentType(contentType)) {
    return NextResponse.json({ error: 'Dieser Dateityp ist aus Sicherheitsgründen nicht erlaubt (z. B. HTML, SVG, Skripte).' }, { status: 400 });
  }

  try {
    const result = await generatePresignedUploadUrl(fileName, contentType, isPublic);
    return NextResponse.json(result);
  } catch (error: any) {
    console.error('Presigned URL error:', error?.message);
    return NextResponse.json({ error: 'Upload-Fehler' }, { status: 500 });
  }
}
