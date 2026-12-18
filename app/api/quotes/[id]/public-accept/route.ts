export const dynamic = 'force-dynamic';

import { prisma } from '@/lib/prisma';
import { parseId } from '@/lib/security/api-guard';
import { checkQuoteToken } from '@/lib/security/signed-token';
import { acceptQuote } from '@/lib/quotes/accept';
import {
  formatGermanDate,
  isQuoteExpired,
  quotePage,
  statusPage,
  type PublicContact,
} from '@/lib/quotes/public-accept-page';

/*
 * Oeffentliche Angebotsannahme.
 *
 * Zugriff nur mit signiertem Token aus der Angebots-E-Mail
 * (?t=v1.<ablauf>.<signatur>, gebunden an die Angebots-ID).
 * Ohne gueltigen Token werden keine Angebotsdaten angezeigt und nichts
 * veraendert. Annehmbar ist nur ein versendetes Angebot (GESENDET), das
 * noch gueltig ist.
 */

const MAX_FORM_BYTES = 4096;

async function loadContact(): Promise<PublicContact> {
  try {
    const s = await prisma.settings.findUnique({
      where: { id: 1 },
      select: { companyName: true, phone: true, email: true },
    });
    return s ?? {};
  } catch {
    return {};
  }
}

async function invalidLinkPage(reason: 'missing' | 'invalid' | 'expired') {
  const contact = await loadContact();
  if (reason === 'expired') {
    return statusPage(
      'error',
      'Link abgelaufen',
      'Dieser Annahme-Link ist abgelaufen. Bitte kontaktieren Sie uns, gerne senden wir Ihnen ein aktuelles Angebot.',
      contact,
      410,
    );
  }
  return statusPage(
    'error',
    'Link ungültig',
    'Dieser Link ist nicht (mehr) gültig. Bitte verwenden Sie den Link aus Ihrer aktuellen Angebots-E-Mail oder kontaktieren Sie uns, gerne senden wir Ihnen einen neuen Link.',
    contact,
    403,
  );
}

async function notFoundPage() {
  const contact = await loadContact();
  return statusPage('error', 'Angebot nicht gefunden', 'Dieses Angebot existiert nicht mehr. Bitte kontaktieren Sie uns.', contact, 404);
}

async function notAcceptablePage(status: string | undefined) {
  const contact = await loadContact();
  if (status === 'ANGENOMMEN') {
    return statusPage(
      'success',
      'Bereits angenommen',
      'Dieses Angebot wurde bereits erfolgreich angenommen. Wir melden uns in Kürze bei Ihnen, um einen Termin zu vereinbaren.',
      contact,
    );
  }
  if (status === 'STORNIERT') {
    return statusPage('error', 'Angebot storniert', 'Dieses Angebot wurde storniert und kann nicht mehr angenommen werden.', contact, 409);
  }
  if (status === 'ABGELEHNT') {
    return statusPage('error', 'Angebot nicht mehr verfügbar', 'Dieses Angebot kann nicht mehr angenommen werden.', contact, 409);
  }
  return statusPage(
    'info',
    'Angebot derzeit nicht verfügbar',
    'Dieses Angebot ist derzeit nicht zur Annahme freigegeben. Bitte kontaktieren Sie uns.',
    contact,
    409,
  );
}

async function expiredQuotePage(validUntil: Date) {
  const contact = await loadContact();
  return statusPage(
    'error',
    'Angebot abgelaufen',
    `Dieses Angebot war bis zum ${formatGermanDate(new Date(validUntil))} gültig. Bitte kontaktieren Sie uns, gerne erstellen wir Ihnen ein aktuelles Angebot.`,
    contact,
    410,
  );
}

async function errorPage() {
  const contact = await loadContact();
  return statusPage('error', 'Ein Fehler ist aufgetreten', 'Bitte versuchen Sie es später erneut oder kontaktieren Sie uns direkt.', contact, 500);
}

// GET: Angebot anzeigen (nur mit gueltigem Token, veraendert nichts)
export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    const quoteId = parseId(params.id);
    if (!quoteId) return invalidLinkPage('invalid');

    const token = new URL(request.url).searchParams.get('t');
    const check = checkQuoteToken(quoteId, token);
    if (check !== 'valid' || !token) return invalidLinkPage(check === 'valid' ? 'invalid' : check);

    const quote = await prisma.quote.findUnique({
      where: { id: quoteId },
      include: { items: true, customer: { select: { firstName: true, lastName: true } } },
    });
    if (!quote) return notFoundPage();
    if (quote.status !== 'GESENDET') return notAcceptablePage(quote.status);
    if (quote.validUntil && isQuoteExpired(quote.validUntil)) return expiredQuotePage(quote.validUntil);

    const settings = await prisma.settings.findUnique({
      where: { id: 1 },
      select: { companyName: true, taxInfo: true },
    });

    return quotePage(
      {
        id: quote.id,
        quoteNumber: quote.quoteNumber,
        customerName: `${quote.customer?.firstName ?? ''} ${quote.customer?.lastName ?? ''}`.trim(),
        items: quote.items.map((i) => ({ name: i.name, quantity: i.quantity, total: i.total })),
        discount: quote.discount,
        travelCost: quote.travelCost,
        total: quote.total,
        validUntil: quote.validUntil,
        taxInfo: settings?.taxInfo || 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
        companyName: settings?.companyName || 'IT-Hilfe Schubert',
      },
      token,
    );
  } catch (error) {
    console.error('Quote public-accept GET error:', error);
    return errorPage();
  }
}

async function readFormToken(request: Request): Promise<string | null> {
  const fromQuery = new URL(request.url).searchParams.get('t');
  const length = Number(request.headers.get('content-length') || '0');
  if (length > MAX_FORM_BYTES) return null;
  const text = await request.text().catch(() => '');
  if (text.length > MAX_FORM_BYTES) return null;
  const fromBody = new URLSearchParams(text).get('t');
  return fromBody || fromQuery;
}

// POST: Angebot annehmen (Formular der GET-Seite)
export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const quoteId = parseId(params.id);
    if (!quoteId) return invalidLinkPage('invalid');

    const token = await readFormToken(request);
    const check = checkQuoteToken(quoteId, token);
    if (check !== 'valid') return invalidLinkPage(check);

    const quote = await prisma.quote.findUnique({
      where: { id: quoteId },
      select: { status: true, validUntil: true },
    });
    if (!quote) return notFoundPage();
    if (quote.status !== 'GESENDET') return notAcceptablePage(quote.status);
    if (quote.validUntil && isQuoteExpired(quote.validUntil)) return expiredQuotePage(quote.validUntil);

    const result = await acceptQuote(quoteId, ['GESENDET']);
    if (!result.ok) {
      if (result.reason === 'not_found') return notFoundPage();
      return notAcceptablePage(result.status);
    }

    const contact = await loadContact();
    return statusPage(
      'success',
      'Vielen Dank!',
      `Ihr Angebot wurde angenommen. Rechnung ${result.invoiceNumber} wurde erstellt. Wir melden uns in Kürze bei Ihnen.`,
      contact,
    );
  } catch (error) {
    console.error('Quote public-accept POST error:', error);
    return errorPage();
  }
}
