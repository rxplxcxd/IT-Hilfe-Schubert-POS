import { describe, expect, it } from 'vitest';
import { validateProductInput } from '@/lib/security/product-input';

describe('Produktdaten', () => {
  it('uebernimmt gueltige Werte wie bisher', () => {
    expect(validateProductInput({ name: ' PC-Reinigung ', price: '49.90', unit: 'Stk' }, 'create')).toEqual({
      ok: true,
      value: { name: 'PC-Reinigung', description: '', category: 'FIXED', price: 49.9, unit: 'Stk' },
    });
    const upd = validateProductInput({ name: 'A', price: 0, category: 'HOURLY', sortOrder: '3' }, 'update');
    expect(upd).toEqual({ ok: true, value: { name: 'A', description: '', category: 'HOURLY', price: 0, unit: '', active: true, sortOrder: 3 } });
    expect(validateProductInput({ name: 'A', price: 1, active: false }, 'update')).toMatchObject({ ok: true, value: { active: false } });
  });

  it('lehnt ungueltige Typen, Laengen und Zahlen ab', () => {
    const bad: Record<string, any>[] = [
      {},
      { name: '', price: 1 },
      { name: 'x'.repeat(201), price: 1 },
      { name: 'A', price: 'abc' },
      { name: 'A', price: 2_000_000 },
      { name: 'A', price: 1, description: 'x'.repeat(5001) },
      { name: 'A', price: 1, unit: 'x'.repeat(51) },
      { name: 'A', price: 1, category: { $ne: null } },
      { name: { toString: 'x' }, price: 1 },
    ];
    for (const body of bad) expect(validateProductInput(body, 'create').ok, JSON.stringify(body)).toBe(false);
    expect(validateProductInput({ name: 'A', price: 1, active: 'false' }, 'update').ok).toBe(false);
    expect(validateProductInput({ name: 'A', price: 1, sortOrder: 1.5 }, 'update').ok).toBe(false);
    expect(validateProductInput(null, 'create').ok).toBe(false);
  });
});
