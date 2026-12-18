export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { canAccessBeleg } from '@/lib/access';
import { parseId } from '@/lib/security/api-guard';
import { acceptQuote } from '@/lib/quotes/accept';

// Interne Annahme durch Mitarbeiter/Admin (Button "Annehmen" in der Angebotsansicht).
// Wie in der Oberflaeche nur fuer Entwuerfe und versendete Angebote.
export async function POST(_request: Request, { params }: { params: { id: string } }) {
  try {
    const quoteId = parseId(params.id);
    if (!quoteId) return NextResponse.json({ error: 'Ungültige ID' }, { status: 400 });
    if (!(await canAccessBeleg('quote', quoteId))) {
      return NextResponse.json({ error: 'Kein Zugriff' }, { status: 403 });
    }

    const result = await acceptQuote(quoteId, ['ENTWURF', 'GESENDET']);
    if (!result.ok) {
      if (result.reason === 'not_found') return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 });
      if (result.reason === 'already_accepted') {
        return NextResponse.json({ error: 'Angebot wurde bereits angenommen' }, { status: 409 });
      }
      return NextResponse.json({ error: 'Angebot kann in diesem Status nicht angenommen werden' }, { status: 409 });
    }

    return NextResponse.json({ success: true, invoiceId: result.invoiceId, invoiceNumber: result.invoiceNumber });
  } catch (error: any) {
    console.error('Quote accept error:', error);
    return NextResponse.json({ error: 'Fehler' }, { status: 500 });
  }
}
