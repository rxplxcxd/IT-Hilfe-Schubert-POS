export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readJsonBody, requireApproved } from '@/lib/security/api-guard';
import { validateProductInput } from '@/lib/security/product-input';

// GET: Aktive Produkte (freigegebene Nutzer).
export async function GET() {
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;
  try {
    const products = await prisma.product.findMany({
      where: { active: true },
      orderBy: { sortOrder: 'asc' },
    });
    return NextResponse.json(products ?? []);
  } catch (error: any) {
    console.error('Products GET error:', error?.message);
    return NextResponse.json({ error: 'Fehler beim Laden' }, { status: 500 });
  }
}

// POST: Produkt anlegen (freigegebene Nutzer, wie bisher in der Produktverwaltung).
export async function POST(request: Request) {
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;

  const check = validateProductInput(await readJsonBody(request, 32 * 1024), 'create');
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
  const input = check.value;

  try {
    const maxSort = await prisma.product.aggregate({ _max: { sortOrder: true } });
    const product = await prisma.product.create({
      data: {
        name: input.name,
        description: input.description,
        category: input.category || 'FIXED',
        price: input.price,
        unit: input.unit,
        active: true,
        sortOrder: (maxSort._max.sortOrder ?? 0) + 1,
      },
    });
    return NextResponse.json(product, { status: 201 });
  } catch (error: any) {
    console.error('Products POST error:', error?.message);
    return NextResponse.json({ error: 'Fehler beim Erstellen' }, { status: 500 });
  }
}
