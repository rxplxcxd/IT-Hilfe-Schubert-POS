import fs from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { callRoute } from '../helpers/route';
import { setPersona, state, writes, type PersonaName } from '../helpers/state';
import { SENTINEL, containsImpossibleFilter } from '../helpers/fake-prisma';
import { ADMIN_ONLY, GENERIC_BODY, HANDLERS, OPEN_BY_DESIGN, ROUTE_FILES, paramsFor, urlFor, type Handler } from '../helpers/routes-catalog';

/**
 * Rechte-Matrix ueber ALLE API-Handler.
 *
 * Fuer nicht angemeldete, wartende, abgelehnte und eingeladene Konten gilt fuer
 * jeden nicht oeffentlichen Handler:
 *   - keine Datenbank-Schreibzugriffe, keine E-Mails, keine Speicher-/Auth-/Google-/Netzwerkaufrufe,
 *   - keine Datensaetze in der Antwort (Sentinel-Pruefung),
 *   - Antwort ist eine Ablehnung (401/403) oder eine leere Antwort.
 * Mitarbeiter erhalten auf reinen Admin-Handlern 401/403 ohne Nebenwirkungen.
 */

const report: Record<string, unknown>[] = [];

const READ_OPS = new Set(['findMany', 'findFirst', 'findUnique', 'findFirstOrThrow', 'findUniqueOrThrow', 'count', 'aggregate', 'groupBy']);

/**
 * Lesezugriffe auf Geschaeftsdaten ohne den "unmoeglichen Filter" aus getScope().
 * Ausgenommen: der eigene AppUser-Datensatz (Anmeldung) und $queryRaw (eigene Pruefung).
 */
function unscopedReads(): string[] {
  return state.calls
    .filter((c) => READ_OPS.has(c.op) && c.model !== 'appUser' && !c.model.startsWith('$'))
    .filter((c) => !containsImpossibleFilter(c.args?.where))
    .map((c) => `${c.model}.${c.op}`);
}

function sideEffects() {
  return {
    reads: unscopedReads(),
    writes: writes().map((w) => `${w.model}.${w.op}`),
    emails: state.emails.length,
    storage: state.storageCalls.map((c) => c.op),
    authAdmin: state.authAdminCalls.map((c) => c.op),
    fetch: state.fetchCalls.length,
    google: state.googleCalls.length,
  };
}

/**
 * Handler, die fuer nicht freigegebene Konten bewusst eine neutrale Antwort (200)
 * liefern (Hintergrundabfragen der Oberflaeche: Badge, Widgets). Sie pruefen die
 * Freigabe ausdruecklich und lesen dann keine Daten.
 */
const NEUTRAL_FOR_UNAPPROVED = new Set([
  'GET app/api/activities/route.ts',
  'GET app/api/gmail/auth/route.ts',
  'GET app/api/gmail/unread-count/route.ts',
  'GET app/api/notifications/summary/route.ts',
]);

async function run(h: Handler, persona: PersonaName) {
  setPersona(persona);
  const hasBody = h.method !== 'GET' && h.method !== 'DELETE';
  const res = await callRoute(h.file, h.method, {
    url: urlFor(h.file),
    params: paramsFor(h.file),
    body: hasBody ? GENERIC_BODY : undefined,
  });
  const fx = sideEffects();
  report.push({ persona, handler: h.key, status: res.status, ...fx, sample: res.status < 400 ? res.text.slice(0, 160) : undefined });
  return { res, fx };
}

function expectNoSideEffects(fx: ReturnType<typeof sideEffects>, label: string) {
  expect(fx.writes, `${label}: Schreibzugriffe`).toEqual([]);
  expect(fx.emails, `${label}: E-Mails`).toBe(0);
  expect(fx.storage, `${label}: Speicher`).toEqual([]);
  expect(fx.authAdmin, `${label}: Auth-Admin`).toEqual([]);
  expect(fx.fetch, `${label}: Netzwerk`).toBe(0);
  expect(fx.google, `${label}: Google`).toBe(0);
}

describe('Katalog', () => {
  it('erfasst alle Route-Dateien und Handler', () => {
    expect(ROUTE_FILES.length).toBeGreaterThanOrEqual(78);
    expect(HANDLERS.length).toBeGreaterThanOrEqual(117);
    for (const key of [...Object.keys(OPEN_BY_DESIGN), ...ADMIN_ONLY]) {
      expect(HANDLERS.some((h) => h.key === key), `${key} existiert`).toBe(true);
    }
  });
});

const PROTECTED = HANDLERS.filter((h) => !(h.key in OPEN_BY_DESIGN));
const DENIED_PERSONAS: PersonaName[] = ['anonymous', 'pending', 'rejected', 'invited'];

for (const persona of DENIED_PERSONAS) {
  describe(`Rechte-Matrix: ${persona}`, () => {
    it.each(PROTECTED.map((h) => [h.key, h] as const))('%s', async (_key, h) => {
      const { res, fx } = await run(h, persona);
      const label = `${persona} ${h.key}`;
      expect(res.text, `${label}: Datensatz offengelegt`).not.toContain(SENTINEL);
      expectNoSideEffects(fx, label);
      expect(fx.reads, `${label}: Lesezugriffe ohne Rechtefilter`).toEqual([]);
      if (NEUTRAL_FOR_UNAPPROVED.has(h.key)) {
        expect([200, 401, 403], `${label}: Status ${res.status}`).toContain(res.status);
      } else {
        expect([401, 403], `${label}: Status ${res.status} (${res.text.slice(0, 120)})`).toContain(res.status);
      }
    });
  });
}

describe('Rechte-Matrix: Mitarbeiter auf Admin-Handlern', () => {
  it.each(HANDLERS.filter((h) => ADMIN_ONLY.has(h.key)).map((h) => [h.key, h] as const))('%s', async (_key, h) => {
    const { res, fx } = await run(h, 'employee');
    expect([401, 403], `${h.key}: Status ${res.status}`).toContain(res.status);
    expect(res.text).not.toContain(SENTINEL);
    expectNoSideEffects(fx, `employee ${h.key}`);
  });
});

afterAll(() => {
  const out = process.env.AUTHZ_REPORT;
  if (out) fs.writeFileSync(out, JSON.stringify(report, null, 1));
});
