export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { parseId, readJsonBody, requireApproved } from '@/lib/security/api-guard';
import { validateProductInput } from '@/lib/security/product-input';

export async function PUT(request: Request, { params }: { params: { id: string } }) {
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: 'Ungültige ID' }, { status: 400 });

  const check = validateProductInput(await readJsonBody(request, 32 * 1024), 'update');
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
  const input = check.value;

  try {
    const exists = await prisma.product.findUnique({ where: { id }, select: { id: true } });
    if (!exists) return NextResponse.json({ error: 'Produkt nicht gefunden' }, { status: 404 });
    const product = await prisma.product.update({
      where: { id },
      data: {
        name: input.name,
        description: input.description,
        ...(input.category !== undefined ? { category: input.category } : {}),
        price: input.price,
        unit: input.unit,
        active: input.active ?? true,
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      },
    });
    return NextResponse.json(product);
  } catch (error: any) {
    console.error('Product PUT error:', error?.message);
    return NextResponse.json({ error: 'Fehler beim Aktualisieren' }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: 'Ungültige ID' }, { status: 400 });

  try {
    // Weiches Loeschen wie bisher: nur deaktivieren.
    const result = await prisma.product.updateMany({ where: { id }, data: { active: false } });
    if (result.count === 0) return NextResponse.json({ error: 'Produkt nicht gefunden' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Product DELETE error:', error?.message);
    return NextResponse.json({ error: 'Fehler beim Löschen' }, { status: 500 });
  }
}
