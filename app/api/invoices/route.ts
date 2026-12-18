export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getScope, canAccessCustomer, scopeFromAccess } from '@/lib/access';
import { requireApproved } from '@/lib/security/api-guard';

export async function GET() {
  // Nur freigegebene Konten; Datentrennung wie bisher ueber den Scope.
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;
  try {
    const scope = scopeFromAccess(guard.access);
    const invoices = await prisma.invoice.findMany({
      where: { ...scope.customerWhere },
      include: { customer: true, items: true },
      orderBy: { createdAt: 'desc' },
    });
    return NextResponse.json(invoices ?? []);
  } catch (error: any) {
    console.error('Invoices GET error:', error);
    return NextResponse.json([], { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const scope = await getScope();
    const data = await request.json();
    if (!(await canAccessCustomer(data?.customerId))) {
      return NextResponse.json({ error: 'Kein Zugriff auf diesen Kunden' }, { status: 403 });
    }
    const items = data?.items ?? [];

    // Calculate subtotal
    const subtotal = items.reduce((sum: number, item: any) => sum + ((item?.unitPrice ?? 0) * (item?.quantity ?? 1)), 0);
    const travelCost = data?.travelCost ?? 0;
    const discount = data?.discount ?? 0;
    const total = subtotal - discount + travelCost;

    // Generate unified case number
    const { getNextCaseNumber, getCaseSubNumbers } = await import('@/lib/case-number');
    const caseNumber = data?.caseNumber || await getNextCaseNumber(scope.access?.employeeNo);
    const { invoiceNumber } = getCaseSubNumbers(caseNumber);

    const invoice = await prisma.invoice.create({
      data: {
        invoiceNumber,
        caseNumber,
        customerId: data?.customerId,
        subtotal,
        discount,
        travelCost,
        total,
        paymentMethod: data?.paymentMethod ?? 'BAR',
        notes: data?.notes ?? '',
        items: {
          create: items.map((item: any) => ({
            productId: item?.productId ?? null,
            name: item?.name ?? '',
            quantity: item?.quantity ?? 1,
            unitPrice: item?.unitPrice ?? 0,
            total: (item?.unitPrice ?? 0) * (item?.quantity ?? 1),
          })),
        },
      },
      include: { customer: true, items: true },
    });

    return NextResponse.json(invoice);
  } catch (error: any) {
    console.error('Invoice create error:', error);
    return NextResponse.json({ error: 'Fehler beim Erstellen der Rechnung' }, { status: 500 });
  }
}
