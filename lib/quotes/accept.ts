import { prisma } from '@/lib/prisma';
import { getCaseSubNumbers } from '@/lib/case-number';

/**
 * Nimmt ein Angebot an und erzeugt die zugehoerige Rechnung.
 *
 * Schutz vor Doppelannahme ohne Datenbank-Transaktion (Pooler mit
 * connection_limit=1): Der Statuswechsel wird zuerst atomar "beansprucht"
 * (updateMany mit Bedingung auf den bisherigen Status). Nur genau ein
 * Aufruf kann dabei erfolgreich sein. Schlaegt das Anlegen der Rechnung
 * fehl, wird der Status wieder zurueckgesetzt.
 */

export type AcceptQuoteResult =
  | { ok: true; invoiceId: number; invoiceNumber: string }
  | { ok: false; reason: 'not_found' | 'already_accepted' | 'not_acceptable'; status?: string };

export async function acceptQuote(quoteId: number, allowedStatuses: readonly string[]): Promise<AcceptQuoteResult> {
  const quote = await prisma.quote.findUnique({
    where: { id: quoteId },
    include: { items: true },
  });
  if (!quote) return { ok: false, reason: 'not_found' };
  if (quote.status === 'ANGENOMMEN') return { ok: false, reason: 'already_accepted', status: quote.status };
  if (!allowedStatuses.includes(quote.status)) return { ok: false, reason: 'not_acceptable', status: quote.status };

  const acceptedAt = new Date();
  const claim = await prisma.quote.updateMany({
    where: { id: quoteId, status: quote.status, convertedInvoiceId: null },
    data: { status: 'ANGENOMMEN', acceptedAt },
  });
  if (claim.count !== 1) {
    const current = await prisma.quote.findUnique({ where: { id: quoteId }, select: { status: true } });
    if (current?.status === 'ANGENOMMEN') return { ok: false, reason: 'already_accepted', status: 'ANGENOMMEN' };
    return { ok: false, reason: 'not_acceptable', status: current?.status };
  }

  const caseNumber = quote.caseNumber;
  const { invoiceNumber } = getCaseSubNumbers(caseNumber);

  let invoiceId: number;
  try {
    const invoice = await prisma.invoice.create({
      data: {
        invoiceNumber,
        caseNumber,
        customerId: quote.customerId,
        subtotal: quote.subtotal,
        discount: quote.discount,
        travelCost: quote.travelCost,
        total: quote.total,
        paymentMethod: 'BAR',
        status: 'OFFEN',
        notes: `Erstellt aus Angebot ${quote.quoteNumber}`,
        items: {
          create: quote.items.map((item) => ({
            productId: item.productId,
            name: item.name,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            total: item.total,
          })),
        },
      },
    });
    invoiceId = invoice.id;
  } catch (error) {
    // Ausgleich: Annahme zuruecknehmen, damit ein erneuter Versuch moeglich ist.
    await prisma.quote
      .updateMany({
        where: { id: quoteId, status: 'ANGENOMMEN', convertedInvoiceId: null, acceptedAt },
        data: { status: quote.status, acceptedAt: quote.acceptedAt },
      })
      .catch((revertError) => console.error('Angebotsannahme: Ruecksetzen fehlgeschlagen', revertError));
    throw error;
  }

  try {
    await prisma.quote.update({ where: { id: quoteId }, data: { convertedInvoiceId: invoiceId } });
  } catch (error) {
    // Rechnung existiert bereits und das Angebot ist angenommen: nicht zuruecksetzen.
    console.error('Angebotsannahme: Verknuepfung zur Rechnung konnte nicht gespeichert werden', error);
  }

  return { ok: true, invoiceId, invoiceNumber };
}
