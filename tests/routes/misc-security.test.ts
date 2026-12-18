import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { callRoute, REPO_ROOT } from '../helpers/route';
import { callsOf, PERSONAS, setPersona, state, writes } from '../helpers/state';
import { createOAuthState } from '@/lib/security/signed-token';
import { OPEN_BY_DESIGN, ROUTE_FILES } from '../helpers/routes-catalog';

const CALLBACK = 'app/api/gmail/callback/route.ts';
const CRON = 'app/api/cron/ticket-reminders/route.ts';
const CSP = 'app/api/csp-report/route.ts';
const GMAIL_SEND = 'app/api/gmail/send/route.ts';
const INVOICE_MAIL = 'app/api/invoices/[id]/email/route.ts';
const ORDER_MAIL = 'app/api/orders/[id]/email/route.ts';
const REVIEW = 'app/api/customers/[id]/review/route.ts';

afterEach(() => {
  delete process.env.CRON_SECRET;
  delete process.env.VERCEL_ENV;
});

describe('S-17: Gmail-OAuth-Rueckruf', () => {
  const cb = (q: string) => `https://www.ithilfeschubert.xyz/api/gmail/callback${q}`;
  const location = (res: { headers: Headers }) => res.headers.get('location') || '';

  it('ohne Anmeldung oder Freigabe keine Verknuepfung', async () => {
    expect(location(await callRoute(CALLBACK, 'GET', { url: cb('?code=abc') }))).toContain('gmail_error=no_user');
    setPersona('pending');
    expect(location(await callRoute(CALLBACK, 'GET', { url: cb(`?code=abc&state=${createOAuthState(PERSONAS.pending.id)}`) }))).toContain('gmail_error=no_user');
    expect(writes()).toHaveLength(0);
  });

  it.each([
    ['ohne state', ''],
    ['alter state (nur Nutzer-ID)', '&state=14'],
    ['state eines anderen Nutzers', `&state=${encodeURIComponent(createOAuthState(15))}`],
    ['abgelaufener state', `&state=${encodeURIComponent(createOAuthState(14, Date.now() - 16 * 60_000))}`],
    ['manipulierter state', `&state=${encodeURIComponent(createOAuthState(14).slice(0, -2) + 'AA')}`],
  ])('%s -> invalid_state, keine Token-Speicherung', async (_n, q) => {
    setPersona('employee');
    const res = await callRoute(CALLBACK, 'GET', { url: cb(`?code=abc${q}`) });
    expect(location(res)).toContain('gmail_error=invalid_state');
    expect(writes()).toHaveLength(0);
    expect(state.googleCalls).toHaveLength(0);
  });

  it('gueltiger state des angemeldeten Nutzers passiert die Pruefung', async () => {
    setPersona('employee');
    const res = await callRoute(CALLBACK, 'GET', { url: cb(`?code=abc&state=${encodeURIComponent(createOAuthState(14))}`) });
    expect(location(res)).not.toContain('invalid_state');
    expect(location(res)).not.toContain('no_user');
  });
});

describe('S-16: Cron-Route', () => {
  const run = (opts: { headers?: Record<string, string>; q?: string } = {}) =>
    callRoute(CRON, 'GET', { url: `https://www.ithilfeschubert.xyz/api/cron/ticket-reminders${opts.q ?? ''}`, headers: opts.headers });

  it('ohne CRON_SECRET niemals ausfuehrbar', async () => {
    expect((await run({ headers: { authorization: 'Bearer ' } })).status).toBe(401);
    expect((await run({ headers: { authorization: 'Bearer undefined' } })).status).toBe(401);
  });

  it('nur mit korrektem Bearer-Header, nicht per URL', async () => {
    process.env.CRON_SECRET = 'cron-test-secret-0123456789abcdefghijklmnop';
    state.overrides['ticket.findMany'] = () => [];
    expect((await run()).status).toBe(401);
    expect((await run({ q: `?secret=${process.env.CRON_SECRET}` })).status).toBe(401);
    expect((await run({ headers: { authorization: 'Bearer falsch' } })).status).toBe(401);
    expect((await run({ headers: { authorization: `bearer ${process.env.CRON_SECRET}` } })).status).toBe(401);
    expect(callsOf('ticket')).toHaveLength(0);
    const ok = await run({ headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    expect(ok.status).toBe(200);
  });
});

describe('CSP-Berichte', () => {
  it('nimmt Berichte an, ohne etwas zu speichern oder zu versenden', async () => {
    const legacy = { 'csp-report': { 'effective-directive': 'script-src', 'blocked-uri': 'https://evil.example/x.js?token=geheim', 'document-uri': 'https://www.ithilfeschubert.xyz/?a=b' } };
    const res = await callRoute(CSP, 'POST', { body: legacy, headers: { 'content-type': 'application/csp-report' } });
    expect(res.status).toBe(204);
    const huge = await callRoute(CSP, 'POST', { rawBody: 'x'.repeat(20_000) });
    expect(huge.status).toBe(204);
    const broken = await callRoute(CSP, 'POST', { rawBody: '{kaputt' });
    expect(broken.status).toBe(204);
    expect(state.calls).toHaveLength(0);
    expect(state.emails).toHaveLength(0);
  });
});

describe('S-19: E-Mail-Versand', () => {
  it('Gmail-Tab: keine Header-Injection ueber Empfaenger, einzeiliger Betreff', async () => {
    setPersona('employee');
    (state.appUsers.find((u) => u.id === 14) as any).emailPrefix = 'mitarbeiter';
    const bad = await callRoute(GMAIL_SEND, 'POST', { body: { to: 'kunde@example.test\r\nBcc: opfer@example.test', subject: 'Hallo', body: 'Text' } });
    expect(bad.status).toBe(400);
    expect(state.emails).toHaveLength(0);
    const ok = await callRoute(GMAIL_SEND, 'POST', { body: { to: 'kunde@example.test', subject: 'Hallo\r\nBcc: opfer@example.test', body: 'Text' } });
    expect(ok.status).toBe(200);
    expect(state.emails[0]).toMatchObject({ to: 'kunde@example.test', subject: 'Hallo Bcc: opfer@example.test' });
    expect(callsOf('emailMessage', 'create')[0].args.data.ownerId).toBe(14);
  });

  it.each([
    [INVOICE_MAIL, 'invoice'],
    [ORDER_MAIL, 'order'],
  ])('%s: Werte escaped, kein Versand aus der Preview', async (route, model) => {
    setPersona('admin');
    state.overrides[`${model}.findUnique`] = () => ({
      id: 4242,
      invoiceNumber: 'RE-<b>1</b>',
      orderNumber: 'AU-<b>1</b>',
      caseNumber: 'V-1',
      total: 10,
      subtotal: 10,
      discount: 0,
      travelCost: 0,
      status: 'OFFEN',
      items: [],
      photos: [],
      completionNotes: '<script>alert(1)</script>',
      customer: { id: 7, ownerId: 15, firstName: '<img src=x onerror=alert(1)>', lastName: 'Test', email: 'kunde@example.test' },
    });
    const res = await callRoute(route, 'POST', { params: { id: '4242' } });
    expect(res.status, res.text).toBe(200);
    const html = state.emails[0].html as string;
    expect(html).not.toMatch(/<script|<img src=x/i);
    expect(state.emails[0].subject).not.toMatch(/[\r\n]/);
    state.emails.length = 0;
    process.env.VERCEL_ENV = 'preview';
    const blocked = await callRoute(route, 'POST', { params: { id: '4242' } });
    expect(blocked.status).toBe(503);
    expect(state.emails).toHaveLength(0);
  });

  it('Bewertungsanfrage: kein Versand aus der Preview', async () => {
    setPersona('admin');
    state.overrides['customer.findUnique'] = () => ({ id: 7, ownerId: 15, firstName: 'Erika', lastName: 'Test', email: 'kunde@example.test' });
    process.env.VERCEL_ENV = 'preview';
    const res = await callRoute(REVIEW, 'POST', { params: { id: '7' } });
    expect(res.status).toBe(503);
    expect(state.emails).toHaveLength(0);
    expect(state.googleCalls).toHaveLength(0);
  });
});

describe('Statische Pruefungen', () => {
  const read = (p: string) => fs.readFileSync(path.join(REPO_ROOT, p), 'utf8');

  it('jede nicht oeffentliche API-Route nutzt eine Rechtepruefung', () => {
    const openFiles = new Set(Object.keys(OPEN_BY_DESIGN).map((k) => k.split(' ')[1]));
    const GUARD = /requireApproved|requireAdmin|requireSession|getScope|scopeFromAccess|canAccess(Customer|Beleg|Expense)|isCurrentUserAdmin|getAccessForCurrentUser/;
    const unguarded = ROUTE_FILES.filter((f) => !openFiles.has(f) && !GUARD.test(read(f)));
    expect(unguarded).toEqual([]);
  });

  it('E-Mail-Ansicht rendert fremdes HTML nicht direkt', () => {
    const src = read('components/views/email-view.tsx');
    expect(src).not.toContain('dangerouslySetInnerHTML');
    expect(src).toContain('SafeEmailFrame');
  });

  it('Buchungsseite sendet das Kalenderdatum statt toISOString()', () => {
    const src = read('app/termin/termin-buchung.tsx');
    expect(src).toContain('localDateOnly(');
    expect(src).not.toMatch(/date:\s*[^,\n]*toISOString\(\)/);
  });

  it('Ticket-Ansicht verlinkt Anhaenge nur ueber safeHttpUrl', () => {
    const src = read('components/views/tickets-view.tsx');
    expect(src).toContain('safeHttpUrl');
  });
});
