import { describe, expect, it } from 'vitest';
import { formatEuro, isQuoteExpired, quotePage, statusPage } from '@/lib/quotes/public-accept-page';

const payload = '<script>alert(1)</script><img src=x onerror=alert(2)>';

describe('Oeffentliche Angebotsseite', () => {
  it('escaped alle Angebotsdaten und enthaelt kein JavaScript', async () => {
    const res = quotePage(
      {
        id: 42,
        quoteNumber: payload,
        customerName: payload,
        items: [{ name: payload, quantity: 2, total: 99.5 }],
        discount: 5,
        travelCost: 10,
        total: 104.5,
        validUntil: new Date('2026-12-31T00:00:00Z'),
        taxInfo: payload,
        companyName: payload,
      },
      'v1.1234567890."><script>alert(3)</script>',
    );
    const html = await res.text();
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<img/i);
    expect(html).not.toMatch(/<[^>]+\son[a-z]+\s*=/i); // kein Tag mit Event-Handler
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('<form method="post" action="/api/quotes/42/public-accept">');
    expect(html).toContain('name="t" value="v1.1234567890.&quot;&gt;&lt;script&gt;alert(3)&lt;/script&gt;"');
    expect(html).toContain('Gültig bis: 31.12.2026');
    expect(html).toContain('99,50 €');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('content-security-policy')).not.toContain('script-src');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-robots-tag')).toContain('noindex');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('escaped Statusseiten inklusive Kontaktdaten', async () => {
    const res = statusPage('error', payload, payload, { companyName: payload, phone: payload, email: payload }, 403);
    expect(res.status).toBe(403);
    const html = await res.text();
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<img/i);
  });

  it('formatiert Betraege deutsch', () => {
    expect(formatEuro(1234.5)).toBe('1234,50 €');
    expect(formatEuro(0)).toBe('0,00 €');
  });
});

describe('Gueltigkeit des Angebots (Kalendertag in Berlin)', () => {
  it('gilt im Winter bis 23:59 Uhr Berliner Zeit am letzten Tag', () => {
    const until = new Date('2026-12-31T00:00:00Z');
    expect(isQuoteExpired(until, new Date('2026-12-31T22:59:59Z'))).toBe(false);
    expect(isQuoteExpired(until, new Date('2026-12-31T23:00:00Z'))).toBe(true);
  });

  it('gilt im Sommer bis 23:59 Uhr Berliner Sommerzeit', () => {
    const until = new Date('2026-07-31T00:00:00Z');
    expect(isQuoteExpired(until, new Date('2026-07-31T21:59:59Z'))).toBe(false);
    expect(isQuoteExpired(until, new Date('2026-07-31T22:00:00Z'))).toBe(true);
    // als Berliner Mitternacht gespeichert -> gleiches Ergebnis
    const berlinMidnight = new Date('2026-07-30T22:00:00Z');
    expect(isQuoteExpired(berlinMidnight, new Date('2026-07-31T21:59:59Z'))).toBe(false);
    expect(isQuoteExpired(berlinMidnight, new Date('2026-07-31T22:00:00Z'))).toBe(true);
  });

  it('ohne Datum laeuft das Angebot nicht ab', () => {
    expect(isQuoteExpired(null, new Date('2030-01-01T00:00:00Z'))).toBe(false);
  });
});
