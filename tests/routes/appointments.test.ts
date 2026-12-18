import { afterEach, describe, expect, it, vi } from 'vitest';
import { callRoute } from '../helpers/route';
import { callsOf, setPersona, state, writes } from '../helpers/state';
import { SENTINEL } from '../helpers/fake-prisma';

const ROUTE = 'app/api/appointments/route.ts';
const BASE = 'https://www.ithilfeschubert.xyz/api/appointments';

// Oeffnungszeiten wie in der Produktion festgestellt (synthetische Datensaetze)
const SLOTS = [
  ...[1, 2, 3, 4, 5].map((d) => ({ id: d, dayOfWeek: d, startTime: '08:00', endTime: '18:00', active: true, note: SENTINEL })),
  { id: 6, dayOfWeek: 6, startTime: '10:00', endTime: '14:00', active: true, note: SENTINEL },
];

function useSlots(booked: { startTime: string; endTime: string | null; id?: number }[] = []) {
  state.overrides['timeSlot.findMany'] = (args) => SLOTS.filter((s) => s.dayOfWeek === args.where.dayOfWeek && s.active === args.where.active);
  state.overrides['timeSlot.findFirst'] = (args) =>
    SLOTS.find(
      (s) =>
        s.dayOfWeek === args.where.dayOfWeek &&
        s.active === args.where.active &&
        s.startTime === args.where.startTime &&
        s.endTime === args.where.endTime,
    ) ?? null;
  state.overrides['appointment.findMany'] = () => booked;
  state.overrides['appointment.count'] = () => 0;
}

function at(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
}

afterEach(() => {
  vi.useRealTimers();
});

const booking = (over: Record<string, unknown> = {}) => ({
  date: '2026-12-21',
  startTime: '08:00',
  endTime: '18:00',
  customerName: 'Erika Mustermann',
  customerPhone: '+49 30 1234567',
  customerEmail: 'erika@example.test',
  address: 'Musterstraße 1, 12345 Musterstadt',
  description: 'Drucker druckt nicht',
  hp: '',
  fillMs: 15000,
  ...over,
});

describe('S-01: Terminliste nur mit Freigabe', () => {
  it.each(['', '?status=OFFEN', '?status=__NONEXISTENT__', '?public=1', '?public=TRUE'])('anonym GET %s -> 401', async (q) => {
    const res = await callRoute(ROUTE, 'GET', { url: BASE + q });
    expect(res.status).toBe(401);
    expect(res.text).not.toContain(SENTINEL);
    expect(callsOf('appointment')).toHaveLength(0);
  });

  it.each(['pending', 'rejected', 'invited'] as const)('%s GET -> 403', async (p) => {
    setPersona(p);
    const res = await callRoute(ROUTE, 'GET', { url: BASE });
    expect(res.status).toBe(403);
    expect(callsOf('appointment')).toHaveLength(0);
  });

  it('freigegebene Mitarbeiter sehen die Terminliste (bestehende Funktion)', async () => {
    setPersona('employee');
    const res = await callRoute(ROUTE, 'GET', { url: BASE + '?status=OFFEN' });
    expect(res.status).toBe(200);
    expect(callsOf('appointment', 'findMany')[0].args.where).toEqual({ status: 'OFFEN' });
    expect((await callRoute(ROUTE, 'GET', { url: BASE + '?status=DROP' })).status).toBe(400);
  });
});

describe('Oeffentliche freie Zeiten (F-01)', () => {
  it('Montag liefert das Montagsfenster mit korrekten Berliner Tagesgrenzen', async () => {
    at('2026-12-17T12:00:00Z');
    useSlots();
    const res = await callRoute(ROUTE, 'GET', { url: `${BASE}?public=true&date=2026-12-21` });
    expect(res.status).toBe(200);
    expect(res.json).toEqual([{ id: 1, startTime: '08:00', endTime: '18:00' }]);
    expect(res.text).not.toContain(SENTINEL); // nur id/start/end
    expect(callsOf('timeSlot', 'findMany')[0].args.where).toEqual({ dayOfWeek: 1, active: true });
    const range = callsOf('appointment', 'findMany')[0].args.where.date;
    expect(range.gte.toISOString()).toBe('2026-12-20T23:00:00.000Z');
    expect(range.lt.toISOString()).toBe('2026-12-21T23:00:00.000Z');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it.each([
    ['2026-12-21', 1, [['08:00', '18:00']]],
    ['2026-12-22', 2, [['08:00', '18:00']]],
    ['2026-12-23', 3, [['08:00', '18:00']]],
    ['2026-12-24', 4, [['08:00', '18:00']]],
    ['2026-12-25', 5, [['08:00', '18:00']]],
    ['2026-12-26', 6, [['10:00', '14:00']]],
    ['2026-12-27', 0, []],
  ])('%s (Wochentag %i)', async (date, weekday, expected) => {
    at('2026-12-17T12:00:00Z');
    useSlots();
    const res = await callRoute(ROUTE, 'GET', { url: `${BASE}?public=true&date=${date}` });
    expect(callsOf('timeSlot', 'findMany')[0].args.where.dayOfWeek).toBe(weekday);
    expect(res.json.map((s: any) => [s.startTime, s.endTime])).toEqual(expected);
  });

  it('Sommerzeit-Beginn: Tagesgrenzen des 29.03.2026 (23 Stunden) und Samstag davor', async () => {
    at('2026-03-20T10:00:00Z');
    useSlots();
    await callRoute(ROUTE, 'GET', { url: `${BASE}?public=true&date=2026-03-29` });
    const range = callsOf('appointment', 'findMany')[0]?.args.where.date;
    expect(callsOf('timeSlot', 'findMany')[0].args.where.dayOfWeek).toBe(0);
    expect(range.gte.toISOString()).toBe('2026-03-28T23:00:00.000Z');
    expect(range.lt.toISOString()).toBe('2026-03-29T22:00:00.000Z');
    state.calls = [];
    const sat = await callRoute(ROUTE, 'GET', { url: `${BASE}?public=true&date=2026-03-28` });
    expect(sat.json).toEqual([{ id: 6, startTime: '10:00', endTime: '14:00' }]);
    state.calls = [];
    const mon = await callRoute(ROUTE, 'GET', { url: `${BASE}?public=true&date=2026-03-30` });
    expect(mon.json).toEqual([{ id: 1, startTime: '08:00', endTime: '18:00' }]);
  });

  it('Winterzeit-Beginn: Tagesgrenzen des 25.10.2026 (25 Stunden)', async () => {
    at('2026-10-20T10:00:00Z');
    useSlots();
    await callRoute(ROUTE, 'GET', { url: `${BASE}?public=true&date=2026-10-25` });
    const range = callsOf('appointment', 'findMany')[0]?.args.where.date;
    expect(range.gte.toISOString()).toBe('2026-10-24T22:00:00.000Z');
    expect(range.lt.toISOString()).toBe('2026-10-25T23:00:00.000Z');
    state.calls = [];
    const mon = await callRoute(ROUTE, 'GET', { url: `${BASE}?public=true&date=2026-10-26` });
    expect(mon.json).toEqual([{ id: 1, startTime: '08:00', endTime: '18:00' }]);
  });

  it('Datumswechsel: kurz nach Mitternacht Berlin gilt bereits der neue Tag', async () => {
    at('2026-12-20T23:30:00Z'); // Montag, 00:30 Uhr in Berlin
    useSlots();
    const res = await callRoute(ROUTE, 'GET', { url: `${BASE}?public=true&date=2026-12-21` });
    expect(res.json).toEqual([{ id: 1, startTime: '08:00', endTime: '18:00' }]);
    state.calls = [];
    const yesterday = await callRoute(ROUTE, 'GET', { url: `${BASE}?public=true&date=2026-12-20` });
    expect(yesterday.json).toEqual([]);
  });

  it('belegte Fenster werden nicht angeboten, abgesagte zaehlen nicht', async () => {
    at('2026-12-17T12:00:00Z');
    useSlots([{ startTime: '08:00', endTime: '18:00' }]);
    const res = await callRoute(ROUTE, 'GET', { url: `${BASE}?public=true&date=2026-12-21` });
    expect(res.json).toEqual([]);
    expect(callsOf('appointment', 'findMany')[0].args.where.status).toEqual({ in: ['OFFEN', 'BESTAETIGT'] });
  });

  it('heute nur Fenster, die noch nicht vorbei sind', async () => {
    useSlots();
    at('2026-12-21T16:59:00Z'); // 17:59 Berlin
    expect((await callRoute(ROUTE, 'GET', { url: `${BASE}?public=true&date=2026-12-21` })).json).toHaveLength(1);
    at('2026-12-21T17:00:00Z'); // 18:00 Berlin
    expect((await callRoute(ROUTE, 'GET', { url: `${BASE}?public=true&date=2026-12-21` })).json).toEqual([]);
  });

  it('ungueltige, vergangene und zu ferne Daten liefern eine leere Liste ohne DB-Abfrage', async () => {
    at('2026-12-17T12:00:00Z');
    useSlots();
    for (const date of ['', 'x', '2026-02-30', '2026-12-16', '2027-06-16', "2026-12-21'--"]) {
      state.calls = [];
      const res = await callRoute(ROUTE, 'GET', { url: `${BASE}?public=true&date=${encodeURIComponent(date)}` });
      expect(res.json, date).toEqual([]);
      expect(state.calls, date).toHaveLength(0);
    }
    const edge = await callRoute(ROUTE, 'GET', { url: `${BASE}?public=true&date=2027-06-15` }); // genau 180 Tage
    expect(edge.json).toEqual([{ id: 2, startTime: '08:00', endTime: '18:00' }]);
  });
});

describe('Oeffentliche Buchung', () => {
  it('speichert die Buchung fuer den gewaehlten Berliner Tag und benachrichtigt (nur Test-Mails)', async () => {
    at('2026-12-17T12:00:00Z');
    useSlots();
    const res = await callRoute(ROUTE, 'POST', { body: booking() });
    expect(res.status).toBe(201);
    const create = callsOf('appointment', 'create');
    expect(create).toHaveLength(1);
    expect(create[0].args.data.date.toISOString()).toBe('2026-12-20T23:00:00.000Z');
    expect(create[0].args.data).toMatchObject({ startTime: '08:00', endTime: '18:00', customerName: 'Erika Mustermann' });
    expect(Object.keys(create[0].args.data).sort()).toEqual(
      ['address', 'customerEmail', 'customerName', 'customerPhone', 'date', 'description', 'endTime', 'startTime'].sort(),
    );
    // Mails werden in Tests nur protokolliert, nie versendet.
    expect(state.emails.map((m) => m.to)).toEqual(['erika@example.test', 'inhaber@example.test']);
    const customerMail = state.emails[0].html as string;
    expect(customerMail).toContain('Montag, 21. Dezember 2026');
    expect(customerMail).not.toContain('Musterstraße');
    expect(customerMail).not.toContain('Drucker druckt nicht');
    expect(state.fetchCalls).toHaveLength(0);
  });

  it('Sommerzeit: Speicherung als Berliner Mitternacht', async () => {
    at('2026-07-10T08:00:00Z');
    useSlots();
    const res = await callRoute(ROUTE, 'POST', { body: booking({ date: '2026-07-15' }) });
    expect(res.status).toBe(201);
    expect(callsOf('appointment', 'create')[0].args.data.date.toISOString()).toBe('2026-07-14T22:00:00.000Z');
  });

  it('Samstag nur mit den Samstagszeiten buchbar', async () => {
    at('2026-12-17T12:00:00Z');
    useSlots();
    const wrong = await callRoute(ROUTE, 'POST', { body: booking({ date: '2026-12-26' }) });
    expect(wrong.status).toBe(400);
    const ok = await callRoute(ROUTE, 'POST', { body: booking({ date: '2026-12-26', startTime: '10:00', endTime: '14:00' }) });
    expect(ok.status).toBe(201);
  });

  it('Sonntag und erfundene Zeitfenster werden abgelehnt', async () => {
    at('2026-12-17T12:00:00Z');
    useSlots();
    expect((await callRoute(ROUTE, 'POST', { body: booking({ date: '2026-12-27' }) })).status).toBe(400);
    expect((await callRoute(ROUTE, 'POST', { body: booking({ startTime: '07:00', endTime: '23:00' }) })).status).toBe(400);
    expect(callsOf('appointment', 'create')).toHaveLength(0);
  });

  it('alter Browser-Tab mit ISO-Datum bucht den richtigen Tag', async () => {
    at('2026-12-17T12:00:00Z');
    useSlots();
    const res = await callRoute(ROUTE, 'POST', { body: booking({ date: '2026-12-20T23:00:00.000Z' }) });
    expect(res.status).toBe(201);
    expect(callsOf('appointment', 'create')[0].args.data.date.toISOString()).toBe('2026-12-20T23:00:00.000Z');
  });

  it('belegtes Fenster -> 409 ohne Speicherung', async () => {
    at('2026-12-17T12:00:00Z');
    useSlots([{ id: 77, startTime: '09:00', endTime: '10:00' }]);
    const res = await callRoute(ROUTE, 'POST', { body: booking() });
    expect(res.status).toBe(409);
    expect(writes()).toHaveLength(0);
    expect(state.emails).toHaveLength(0);
  });

  it('gleichzeitige Buchung: eigener Datensatz wird zurueckgenommen (keine Doppelbelegung)', async () => {
    at('2026-12-17T12:00:00Z');
    useSlots();
    let findManyCalls = 0;
    state.overrides['appointment.findMany'] = () => (++findManyCalls === 1 ? [] : [{ id: 88, startTime: '08:00', endTime: '18:00' }]);
    const res = await callRoute(ROUTE, 'POST', { body: booking() });
    expect(res.status).toBe(409);
    expect(callsOf('appointment', 'create')).toHaveLength(1);
    const del = callsOf('appointment', 'delete');
    expect(del).toHaveLength(1);
    expect(del[0].args.where).toEqual({ id: 4243 });
    expect(state.emails).toHaveLength(0);
  });

  it('Mengenbegrenzung -> 429 ohne Speicherung', async () => {
    at('2026-12-17T12:00:00Z');
    useSlots();
    state.overrides['appointment.count'] = (args) => (args.where.customerPhone ? 3 : 0);
    const res = await callRoute(ROUTE, 'POST', { body: booking() });
    expect(res.status).toBe(429);
    expect(writes()).toHaveLength(0);
    state.overrides['appointment.count'] = (args) => (args.where.customerPhone || args.where.customerEmail ? 0 : 20);
    expect((await callRoute(ROUTE, 'POST', { body: booking() })).status).toBe(429);
  });

  it('Spam-Schutz: Honeypot, zu schnelles Absenden, fehlende Ausfuellzeit', async () => {
    at('2026-12-17T12:00:00Z');
    useSlots();
    expect((await callRoute(ROUTE, 'POST', { body: booking({ hp: 'x' }) })).status).toBe(400);
    expect((await callRoute(ROUTE, 'POST', { body: booking({ fillMs: 500 }) })).status).toBe(400);
    const { fillMs: _f, ...noFill } = booking();
    const reload = await callRoute(ROUTE, 'POST', { body: noFill });
    expect(reload.status).toBe(400);
    expect(reload.json.error).toContain('neu');
    expect(writes()).toHaveLength(0);
    expect(state.emails).toHaveLength(0);
  });

  it('Validierung: Links im Namen, kaputtes JSON, zu grosser Body', async () => {
    at('2026-12-17T12:00:00Z');
    useSlots();
    expect((await callRoute(ROUTE, 'POST', { body: booking({ customerName: '<a href=https://x.example>Gewinn</a>' }) })).status).toBe(400);
    expect((await callRoute(ROUTE, 'POST', { rawBody: '{kaputt', headers: { 'content-type': 'application/json' } })).status).toBe(400);
    expect((await callRoute(ROUTE, 'POST', { body: booking({ description: 'x'.repeat(20_000) }) })).status).toBe(400);
    expect(writes()).toHaveLength(0);
  });

  it('Vergangenheit, heute vorbei und zu weit in der Zukunft', async () => {
    useSlots();
    at('2026-12-17T12:00:00Z');
    expect((await callRoute(ROUTE, 'POST', { body: booking({ date: '2026-12-16', startTime: '08:00' }) })).status).toBe(400);
    expect((await callRoute(ROUTE, 'POST', { body: booking({ date: '2027-06-21' }) })).status).toBe(400);
    at('2026-12-21T17:30:00Z'); // Montag 18:30 Berlin
    expect((await callRoute(ROUTE, 'POST', { body: booking() })).status).toBe(400);
    expect(writes()).toHaveLength(0);
  });

  it('HTML im Anliegen wird in der Inhaber-Mail escaped', async () => {
    at('2026-12-17T12:00:00Z');
    useSlots();
    const res = await callRoute(ROUTE, 'POST', { body: booking({ description: '<script>alert(1)</script><a href="https://phish.example">Link</a>' }) });
    expect(res.status).toBe(201);
    const adminMail = state.emails.find((m) => m.to === 'inhaber@example.test')!.html as string;
    expect(adminMail).not.toContain('<script');
    expect(adminMail).not.toContain('href="https://phish.example"');
    expect(adminMail).toContain('&lt;script&gt;');
  });
});
