import { afterEach, describe, expect, it } from 'vitest';
import { callRoute } from '../helpers/route';
import { callsOf, setPersona, state, writes } from '../helpers/state';
import { checkQuoteToken, createQuoteToken } from '@/lib/security/signed-token';

const PUBLIC = 'app/api/quotes/[id]/public-accept/route.ts';
const ACCEPT = 'app/api/quotes/[id]/accept/route.ts';
const SEND = 'app/api/quotes/[id]/send/route.ts';
const url = (id: number | string, q = '') => `https://www.ithilfeschubert.xyz/api/quotes/${id}/public-accept${q}`;

/** Zustandsbehaftetes Test-Angebot (synthetisch). */
function useQuote(over: Record<string, any> = {}) {
  const q: Record<string, any> = {
    id: 42,
    quoteNumber: 'AN-2026-0042',
    caseNumber: 'V-2026-0042',
    status: 'GESENDET',
    validUntil: null,
    convertedInvoiceId: null,
    acceptedAt: null,
    customerId: 7,
    subtotal: 100,
    discount: 0,
    travelCost: 0,
    total: 100,
    items: [{ productId: null, name: 'PC-Reinigung', quantity: 1, unitPrice: 100, total: 100 }],
    customer: { firstName: 'Erika', lastName: 'Mustermann', email: 'erika@example.test', ownerId: 14 },
    ...over,
  };
  state.overrides['quote.findUnique'] = (args) => (args.where.id === q.id ? structuredClone(q) : null);
  state.overrides['quote.updateMany'] = (args) => {
    const w = args.where;
    const statusOk = typeof w.status === 'string' ? w.status === q.status : w.status?.in ? w.status.in.includes(q.status) : true;
    const convOk = !('convertedInvoiceId' in w) || w.convertedInvoiceId === q.convertedInvoiceId;
    const accOk = !('acceptedAt' in w) || +w.acceptedAt === +q.acceptedAt;
    if (w.id === q.id && statusOk && convOk && accOk) {
      Object.assign(q, args.data);
      return { count: 1 };
    }
    return { count: 0 };
  };
  state.overrides['quote.update'] = (args) => {
    Object.assign(q, args.data);
    return structuredClone(q);
  };
  return q;
}

const form = (token: string) => ({ rawBody: new URLSearchParams({ t: token }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });

afterEach(() => {
  process.env.APP_SIGNING_SECRET = 'test-only-signing-secret-0123456789-abcdefghijklmnopqrstuv';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key-not-real-0123456789';
  delete process.env.VERCEL_ENV;
});

describe('S-02: Angebotsseite nur mit gueltigem Token', () => {
  it.each([
    ['ohne Token (alter Link)', ''],
    ['Zufallswert', '?t=abc'],
    ['altes Format', '?t=42'],
    ['Token eines anderen Angebots', `?t=${encodeURIComponent(createQuoteToken(43))}`],
    ['manipulierte Signatur', `?t=${encodeURIComponent(createQuoteToken(42).slice(0, -1) + 'A')}`],
  ])('%s -> 403 ohne Angebotsdaten', async (_n, q) => {
    useQuote();
    const res = await callRoute(PUBLIC, 'GET', { url: url(42, q), params: { id: '42' } });
    expect(res.status).toBe(403);
    expect(res.text).toContain('Link ungültig');
    expect(res.text).not.toContain('AN-2026-0042');
    expect(res.text).not.toContain('Mustermann');
    expect(callsOf('quote')).toHaveLength(0);
    expect(writes()).toHaveLength(0);
  });

  it('abgelaufener Token -> 410', async () => {
    useQuote();
    const old = createQuoteToken(42, Date.now() - 100 * 86_400_000);
    const res = await callRoute(PUBLIC, 'GET', { url: url(42, `?t=${encodeURIComponent(old)}`), params: { id: '42' } });
    expect(res.status).toBe(410);
    expect(res.text).not.toContain('AN-2026-0042');
  });

  it('ungueltige Angebots-ID -> 403', async () => {
    const res = await callRoute(PUBLIC, 'GET', { url: url('42abc'), params: { id: '42abc' } });
    expect(res.status).toBe(403);
  });

  it('gueltiger Token zeigt das Angebot, aendert aber nichts (GET)', async () => {
    useQuote();
    const t = createQuoteToken(42);
    const res = await callRoute(PUBLIC, 'GET', { url: url(42, `?t=${encodeURIComponent(t)}`), params: { id: '42' } });
    expect(res.status).toBe(200);
    expect(res.text).toContain('Angebot AN-2026-0042');
    expect(res.text).toContain('für Erika Mustermann');
    expect(res.text).toContain('<form method="post" action="/api/quotes/42/public-accept">');
    expect(res.text).not.toMatch(/<script/i);
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(writes()).toHaveLength(0);
  });

  it('escaped Angebotsdaten (Stored XSS ueber Positionen/Kundennamen)', async () => {
    useQuote({
      quoteNumber: '<script>alert(1)</script>',
      items: [{ productId: null, name: '<img src=x onerror=alert(1)>', quantity: 1, unitPrice: 1, total: 1 }],
      customer: { firstName: '"><svg onload=alert(1)>', lastName: '', email: 'x@example.test', ownerId: 14 },
    });
    const t = createQuoteToken(42);
    const res = await callRoute(PUBLIC, 'GET', { url: url(42, `?t=${encodeURIComponent(t)}`), params: { id: '42' } });
    expect(res.status).toBe(200);
    expect(res.text).not.toMatch(/<script|<img|<svg/i);
  });

  it.each([
    ['ENTWURF', 409, 'nicht verfügbar'],
    ['STORNIERT', 409, 'storniert'],
    ['ABGELEHNT', 409, 'nicht mehr angenommen'],
    ['ANGENOMMEN', 200, 'Bereits angenommen'],
  ])('Status %s -> %i', async (status, code, text) => {
    useQuote({ status });
    const t = createQuoteToken(42);
    const res = await callRoute(PUBLIC, 'GET', { url: url(42, `?t=${encodeURIComponent(t)}`), params: { id: '42' } });
    expect(res.status).toBe(code);
    expect(res.text).toContain(text);
    expect(res.text).not.toContain('<form');
  });

  it('abgelaufenes Angebot (Gueltigkeitsdatum) -> 410', async () => {
    useQuote({ validUntil: new Date('2020-01-31T00:00:00Z') });
    const t = createQuoteToken(42);
    const res = await callRoute(PUBLIC, 'GET', { url: url(42, `?t=${encodeURIComponent(t)}`), params: { id: '42' } });
    expect(res.status).toBe(410);
    expect(res.text).toContain('31.01.2020');
  });
});

describe('S-02: Annahme per POST', () => {
  it('nimmt genau einmal an und erzeugt genau eine Rechnung', async () => {
    const q = useQuote();
    const t = createQuoteToken(42);
    const first = await callRoute(PUBLIC, 'POST', { url: url(42), params: { id: '42' }, ...form(t) });
    expect(first.status).toBe(200);
    expect(first.text).toContain('Vielen Dank');
    expect(q.status).toBe('ANGENOMMEN');
    expect(q.convertedInvoiceId).toBe(4243);
    expect(callsOf('invoice', 'create')).toHaveLength(1);
    expect(callsOf('invoice', 'create')[0].args.data).toMatchObject({ customerId: 7, total: 100, status: 'OFFEN', paymentMethod: 'BAR' });

    const second = await callRoute(PUBLIC, 'POST', { url: url(42), params: { id: '42' }, ...form(t) });
    expect(second.text).toContain('Bereits angenommen');
    expect(callsOf('invoice', 'create')).toHaveLength(1);
  });

  it('parallele Annahmen erzeugen nur eine Rechnung', async () => {
    useQuote();
    const t = createQuoteToken(42);
    const results = await Promise.all(
      [1, 2, 3].map(() => callRoute(PUBLIC, 'POST', { url: url(42), params: { id: '42' }, ...form(t) })),
    );
    expect(callsOf('invoice', 'create')).toHaveLength(1);
    expect(results.filter((r) => r.text.includes('Vielen Dank'))).toHaveLength(1);
  });

  it('ohne gueltigen Token keine Aenderung', async () => {
    useQuote();
    for (const opts of [form('abc'), form(createQuoteToken(43)), { rawBody: '' }, { rawBody: 't=' + 'x'.repeat(5000) }]) {
      const res = await callRoute(PUBLIC, 'POST', { url: url(42), params: { id: '42' }, ...opts });
      expect(res.status).toBe(403);
    }
    expect(writes()).toHaveLength(0);
  });

  it('Entwurf und abgelaufene Angebote koennen nicht angenommen werden', async () => {
    useQuote({ status: 'ENTWURF' });
    const t = createQuoteToken(42);
    expect((await callRoute(PUBLIC, 'POST', { url: url(42), params: { id: '42' }, ...form(t) })).status).toBe(409);
    useQuote({ validUntil: new Date('2020-01-31T00:00:00Z') });
    expect((await callRoute(PUBLIC, 'POST', { url: url(42), params: { id: '42' }, ...form(t) })).status).toBe(410);
    expect(writes()).toHaveLength(0);
  });

  it('Fehler beim Anlegen der Rechnung setzt die Annahme zurueck', async () => {
    const q = useQuote();
    state.overrides['invoice.create'] = () => {
      throw new Error('DB weg');
    };
    const t = createQuoteToken(42);
    const res = await callRoute(PUBLIC, 'POST', { url: url(42), params: { id: '42' }, ...form(t) });
    expect(res.status).toBe(500);
    expect(q.status).toBe('GESENDET');
    expect(q.convertedInvoiceId).toBeNull();
    expect(res.text).not.toContain('DB weg');
  });
});

describe('Interne Annahme (Mitarbeiter/Admin)', () => {
  it('Mitarbeiter nimmt eigenes Angebot an, zweite Annahme -> 409', async () => {
    setPersona('employee');
    useQuote({ status: 'ENTWURF' });
    const first = await callRoute(ACCEPT, 'POST', { params: { id: '42' } });
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ success: true, invoiceId: 4243 });
    const second = await callRoute(ACCEPT, 'POST', { params: { id: '42' } });
    expect(second.status).toBe(409);
    expect(callsOf('invoice', 'create')).toHaveLength(1);
  });

  it('fremdes Angebot -> 403', async () => {
    setPersona('employee');
    useQuote({ customer: { firstName: 'A', lastName: 'B', email: 'a@example.test', ownerId: 999 } });
    expect((await callRoute(ACCEPT, 'POST', { params: { id: '42' } })).status).toBe(403);
    expect(writes()).toHaveLength(0);
  });

  it('storniertes Angebot -> 409', async () => {
    setPersona('admin');
    useQuote({ status: 'STORNIERT' });
    expect((await callRoute(ACCEPT, 'POST', { params: { id: '42' } })).status).toBe(409);
    expect(writes()).toHaveLength(0);
  });
});

describe('Angebotsversand', () => {
  it('versendet einen signierten Annahme-Link (nur Test-Mail)', async () => {
    setPersona('admin');
    useQuote({ status: 'ENTWURF' });
    const res = await callRoute(SEND, 'POST', { params: { id: '42' } });
    expect(res.status).toBe(200);
    expect(state.emails).toHaveLength(1);
    const html = state.emails[0].html as string;
    const m = /href="(https:\/\/www\.ithilfeschubert\.xyz\/api\/quotes\/42\/public-accept\?t=([^"]+))"/.exec(html);
    expect(m).not.toBeNull();
    expect(checkQuoteToken(42, decodeURIComponent(m![2]))).toBe('valid');
    expect(callsOf('quote', 'updateMany')[0].args).toMatchObject({ data: { status: 'GESENDET' } });
  });

  it('kein Versand aus der Vercel-Preview (503)', async () => {
    setPersona('admin');
    useQuote({ status: 'ENTWURF' });
    process.env.VERCEL_ENV = 'preview';
    const res = await callRoute(SEND, 'POST', { params: { id: '42' } });
    expect(res.status).toBe(503);
    expect(state.emails).toHaveLength(0);
    expect(callsOf('quote', 'updateMany')).toHaveLength(0);
  });

  it('kein Versand ohne Signaturschluessel (fail-closed)', async () => {
    setPersona('admin');
    useQuote({ status: 'ENTWURF' });
    delete process.env.APP_SIGNING_SECRET;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const res = await callRoute(SEND, 'POST', { params: { id: '42' } });
    expect(res.status).toBe(500);
    expect(state.emails).toHaveLength(0);
  });

  it('angenommene Angebote werden nicht erneut versendet', async () => {
    setPersona('admin');
    useQuote({ status: 'ANGENOMMEN' });
    expect((await callRoute(SEND, 'POST', { params: { id: '42' } })).status).toBe(409);
    expect(state.emails).toHaveLength(0);
  });
});
