export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getScope, scopeFromAccess } from '@/lib/access';
import { requireApproved } from '@/lib/security/api-guard';

export async function GET(request: Request) {
  // Nur freigegebene Konten; Datentrennung wie bisher ueber den Scope.
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;
  try {
    const scope = scopeFromAccess(guard.access);
    const url = new URL(request.url);
    const type = url.searchParams.get('type');
    const month = url.searchParams.get('month'); // YYYY-MM
    const where: any = { ...scope.ownerWhere };
    if (type) where.type = type;
    if (month) {
      const [y, m] = month.split('-').map(Number);
      where.date = { gte: new Date(y, m - 1, 1), lt: new Date(y, m, 1) };
    }
    const expenses = await prisma.expense.findMany({
      where,
      orderBy: { date: 'desc' },
      take: 200,
    });
    return NextResponse.json(expenses ?? []);
  } catch (error: any) {
    console.error('Expenses GET error:', error);
    return NextResponse.json([], { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const scope = await getScope();
    if (!scope.access || scope.access.status !== 'APPROVED') {
      return NextResponse.json({ error: 'Nicht freigegeben' }, { status: 403 });
    }
    const body = await request.json();
    const expense = await prisma.expense.create({
      data: {
        type: body.type || 'AUSGABE',
        category: body.category || '',
        description: body.description || '',
        amount: parseFloat(body.amount) || 0,
        date: body.date ? new Date(body.date) : new Date(),
        reference: body.reference || '',
        elsterCategory: body.elsterCategory || '',
        assetType: body.assetType || '',
        afaYears: body.afaYears ? parseInt(String(body.afaYears)) || null : null,
        afaStart: body.afaStart ? new Date(body.afaStart) : (body.assetType === 'AFA' && body.date ? new Date(body.date) : null),
        ownerId: scope.access.id,
      },
    });
    return NextResponse.json(expense, { status: 201 });
  } catch (error: any) {
    console.error('Expenses POST error:', error);
    return NextResponse.json({ error: 'Fehler' }, { status: 500 });
  }
}
