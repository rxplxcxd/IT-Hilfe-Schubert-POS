export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { getFileUrl } from '@/lib/s3';
import { readJsonBody, requireApproved } from '@/lib/security/api-guard';
import { isPublicUploadPath } from '@/lib/security/storage-path';

/**
 * POST: Abruf-URL fuer einen soeben hochgeladenen, oeffentlichen Upload.
 * Nur fuer Pfade im oeffentlichen Upload-Ordner (Format aus lib/s3.ts).
 * Signierte Links auf private Dateien (Personalakte) gibt es nur ueber die
 * dafuer vorgesehene Admin-Route /api/users/[id]/documents/[docId].
 */
export async function POST(request: Request) {
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;

  const body = await readJsonBody(request, 8 * 1024);
  if (!body) return NextResponse.json({ error: 'Ungültige Anfrage' }, { status: 400 });

  if (body.isPublic !== true) {
    return NextResponse.json({ error: 'Nur öffentliche Uploads können hier abgeschlossen werden.' }, { status: 403 });
  }
  const path = body.cloud_storage_path;
  if (!isPublicUploadPath(path)) {
    return NextResponse.json({ error: 'Ungültiger Dateipfad' }, { status: 400 });
  }

  try {
    const fileUrl = await getFileUrl(path, true);
    return NextResponse.json({ fileUrl, cloud_storage_path: path });
  } catch (error: any) {
    console.error('Upload complete error:', error?.message);
    return NextResponse.json({ error: 'Fehler' }, { status: 500 });
  }
}
