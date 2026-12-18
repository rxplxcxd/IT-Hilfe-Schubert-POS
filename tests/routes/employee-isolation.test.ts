import { describe, expect, it } from 'vitest';
import { callRoute } from '../helpers/route';
import { setPersona, state, writes } from '../helpers/state';
import { SENTINEL } from '../helpers/fake-prisma';
import { ADMIN_ONLY, GENERIC_BODY, HANDLERS, OPEN_BY_DESIGN, paramsFor, urlFor, type Handler } from '../helpers/routes-catalog';

/**
 * Datentrennung zwischen Mitarbeitern.
 * Alle Sentinel-Datensaetze der Test-Datenbank gehoeren einem fremden
 * Mitarbeiter (ownerId 999). Ein angemeldeter, freigegebener Mitarbeiter
 * (id 14) darf sie weder sehen noch veraendern.
 */

/** Gemeinsame Ressourcen, die laut bestehender Oberflaeche alle freigegebenen Konten verwalten. */
const SHARED_BY_DESIGN = new Set([
  'PUT app/api/appointments/[id]/route.ts',
  'DELETE app/api/appointments/[id]/route.ts',
  'PUT app/api/products/[id]/route.ts',
  'DELETE app/api/products/[id]/route.ts',
  'DELETE app/api/timeslots/[id]/route.ts',
]);

async function runAsEmployee(h: Handler, body: unknown = GENERIC_BODY, query = '') {
  setPersona('employee');
  const hasBody = h.method !== 'GET' && h.method !== 'DELETE';
  const res = await callRoute(h.file, h.method, {
    url: urlFor(h.file, query),
    params: paramsFor(h.file),
    body: hasBody ? body : undefined,
  });
  return res;
}

function expectUntouched(label: string, allowGoogleClient = false) {
  expect(writes().map((w) => `${w.model}.${w.op}`), `${label}: Schreibzugriffe`).toEqual([]);
  expect(state.emails, `${label}: E-Mails`).toHaveLength(0);
  expect(state.storageCalls.map((c) => c.op), `${label}: Speicher`).toEqual([]);
  // Gmail-Routen des eigenen Postfachs bauen lokal einen OAuth-Client (ohne Netzwerk).
  if (!allowGoogleClient) expect(state.googleCalls, `${label}: Google`).toHaveLength(0);
  expect(state.fetchCalls, `${label}: Netzwerk`).toHaveLength(0);
}

const FOREIGN_RECORD_HANDLERS = HANDLERS.filter(
  (h) => h.file.includes('[id]') && !ADMIN_ONLY.has(h.key) && !(h.key in OPEN_BY_DESIGN) && !SHARED_BY_DESIGN.has(h.key),
);

describe('Mitarbeiter auf Datensaetzen eines anderen Mitarbeiters', () => {
  it('erfasst die Einzel-Datensatz-Handler', () => {
    expect(FOREIGN_RECORD_HANDLERS.length).toBeGreaterThanOrEqual(35);
  });

  it.each(FOREIGN_RECORD_HANDLERS.map((h) => [h.key, h] as const))('%s', async (_key, h) => {
    // photoId fuer DELETE-Foto-Routen, damit die Pruefung bis zur Rechtepruefung kommt
    const query = h.key.includes('photos') && h.method === 'DELETE' ? '?photoId=4242' : '';
    const res = await runAsEmployee(h, GENERIC_BODY, query);
    expect(res.text, `${h.key}: fremde Daten`).not.toContain(SENTINEL);
    expectUntouched(h.key);
    expect([403, 404], `${h.key}: Status ${res.status} (${res.text.slice(0, 120)})`).toContain(res.status);
  });
});

describe('Mitarbeiter legt Belege fuer fremde Kunden an', () => {
  const keys = [
    'POST app/api/invoices/route.ts',
    'POST app/api/orders/route.ts',
    'POST app/api/quotes/route.ts',
    'POST app/api/reminders/route.ts',
    'POST app/api/worklogs/route.ts',
    'POST app/api/devices/route.ts',
    'POST app/api/tickets/route.ts',
    'POST app/api/create-revolut-order/route.ts',
  ];
  it.each(keys)('%s', async (key) => {
    const h = HANDLERS.find((x) => x.key === key)!;
    expect(h, key).toBeDefined();
    const res = await runAsEmployee(h, { ...GENERIC_BODY, customerId: 4242, invoiceId: 4242 });
    expect(res.text).not.toContain(SENTINEL);
    expectUntouched(key);
    expect([400, 403, 404], `${key}: Status ${res.status} (${res.text.slice(0, 120)})`).toContain(res.status);
  });
});

describe('Listen eines Mitarbeiters enthalten keine fremden Datensaetze', () => {
  const SHARED_LISTS = new Set([
    'GET app/api/appointments/route.ts', // Termine: gemeinsamer Kalender
    'GET app/api/products/route.ts', // Produktkatalog
    'GET app/api/timeslots/route.ts', // Oeffnungszeiten
    'GET app/api/employees/public/route.ts', // Namen der Kollegen
  ]);
  const lists = HANDLERS.filter(
    (h) => h.method === 'GET' && !h.file.includes('[') && !ADMIN_ONLY.has(h.key) && !(h.key in OPEN_BY_DESIGN) && !SHARED_LISTS.has(h.key),
  );
  it.each(lists.map((h) => [h.key, h] as const))('%s', async (_key, h) => {
    const query = h.key.includes('reports/monthly') ? '?month=2026-12' : '';
    const res = await runAsEmployee(h, undefined, query);
    expect(res.text, `${h.key}: fremde Daten`).not.toContain(SENTINEL);
    expectUntouched(h.key, h.file.startsWith('app/api/gmail/'));
  });
});
