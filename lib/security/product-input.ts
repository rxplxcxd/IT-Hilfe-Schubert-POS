/**
 * Pruefung der Produktdaten (POST /api/products, PUT /api/products/[id]).
 * Inhaltliche Regeln bleiben wie bisher (z. B. Preis frei waehlbar), es
 * werden nur Typen, Laengen und Zahlenbereiche abgesichert.
 */

export interface ProductInput {
  name: string;
  description: string;
  category?: string;
  price: number;
  unit: string;
  active?: boolean;
  sortOrder?: number;
}

export type ProductValidation = { ok: true; value: ProductInput } | { ok: false; error: string };

const MAX_PRICE = 1_000_000;

export function validateProductInput(body: Record<string, any> | null, mode: 'create' | 'update'): ProductValidation {
  if (!body) return { ok: false, error: 'Ungültige Anfrage' };

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 200) return { ok: false, error: 'Name ist Pflicht (max. 200 Zeichen)' };

  const description = body.description === undefined || body.description === null ? '' : String(body.description);
  if (description.length > 5000) return { ok: false, error: 'Beschreibung zu lang (max. 5000 Zeichen)' };

  let category: string | undefined;
  if (body.category !== undefined && body.category !== null && body.category !== '') {
    if (typeof body.category !== 'string' || body.category.length > 50) return { ok: false, error: 'Ungültige Kategorie' };
    category = body.category;
  } else if (mode === 'create') {
    category = 'FIXED';
  }

  const price = typeof body.price === 'number' ? body.price : parseFloat(String(body.price ?? ''));
  if (!Number.isFinite(price) || Math.abs(price) > MAX_PRICE) return { ok: false, error: 'Ungültiger Preis' };

  const unit = body.unit === undefined || body.unit === null ? '' : String(body.unit);
  if (unit.length > 50) return { ok: false, error: 'Einheit zu lang (max. 50 Zeichen)' };

  const value: ProductInput = { name, description, category, price, unit };

  if (mode === 'update') {
    if (body.active !== undefined && typeof body.active !== 'boolean') return { ok: false, error: 'Ungültiger Wert für "aktiv"' };
    value.active = body.active ?? true;
    if (body.sortOrder !== undefined && body.sortOrder !== null) {
      const so = Number(body.sortOrder);
      if (!Number.isInteger(so) || Math.abs(so) > 1_000_000) return { ok: false, error: 'Ungültige Sortierung' };
      value.sortOrder = so;
    }
  }
  return { ok: true, value };
}
