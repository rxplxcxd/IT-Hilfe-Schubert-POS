import { describe, expect, it } from 'vitest';
import { LIMITS, MIN_FILL_MS, parseBookingDate, validateBookingRequest } from '@/lib/booking/booking-input';
import { BOOKING_RATE_LIMITS, decideBookingRate } from '@/lib/booking/rate-limit';
import { formatDateOnly } from '@/lib/booking/berlin-time';

// Ausschliesslich synthetische Testdaten
const valid = () => ({
  date: '2026-12-21',
  startTime: '08:00',
  endTime: '18:00',
  customerName: 'Erika Mustermann',
  customerPhone: '+49 30 1234567',
  customerEmail: 'erika@example.test',
  address: 'Musterstraße 1, 12345 Musterstadt',
  description: 'Drucker druckt nicht.\nBitte vorher anrufen.',
  hp: '',
  fillMs: 12000,
});

describe('Buchungsanfrage: gueltige Eingaben', () => {
  it('akzeptiert eine normale Anfrage und liefert bereinigte Werte', () => {
    const r = validateBookingRequest(valid());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(formatDateOnly(r.value.date)).toBe('2026-12-21');
    expect(r.value.customerName).toBe('Erika Mustermann');
    expect(r.value.description).toContain('\n');
  });

  it('akzeptiert eine fehlende E-Mail-Adresse (optional)', () => {
    expect(validateBookingRequest({ ...valid(), customerEmail: '' }).ok).toBe(true);
  });

  it('wandelt einen ISO-Zeitpunkt aus alten Browser-Tabs in das Berliner Datum um', () => {
    // Alter Client sendete toISOString() von lokaler Mitternacht: 20.12. 23:00 UTC = 21.12. Berlin
    expect(formatDateOnly(parseBookingDate('2026-12-20T23:00:00.000Z')!)).toBe('2026-12-21');
    expect(formatDateOnly(parseBookingDate('2026-07-14T22:00:00.000Z')!)).toBe('2026-07-15');
    expect(parseBookingDate('2026-12-21T25:00:00Z')).toBeNull();
    expect(parseBookingDate('morgen')).toBeNull();
  });
});

describe('Buchungsanfrage: Spam-Schutz', () => {
  it('lehnt ausgefuelltes Honeypot-Feld ab', () => {
    const r = validateBookingRequest({ ...valid(), hp: 'http://spam.example' });
    expect(r).toMatchObject({ ok: false, reason: 'spam' });
  });

  it('verlangt die Ausfuellzeit und lehnt zu schnelle Anfragen ab', () => {
    const { fillMs: _omit, ...noFill } = valid();
    expect(validateBookingRequest(noFill)).toMatchObject({ ok: false, reason: 'reload' });
    expect(validateBookingRequest({ ...valid(), fillMs: 'abc' })).toMatchObject({ ok: false, reason: 'reload' });
    expect(validateBookingRequest({ ...valid(), fillMs: MIN_FILL_MS - 1 })).toMatchObject({ ok: false, reason: 'spam' });
    expect(validateBookingRequest({ ...valid(), fillMs: MIN_FILL_MS }).ok).toBe(true);
  });

  it('lehnt Links und HTML im Namen ab', () => {
    for (const name of ['Besuchen Sie https://spam.example', 'www.spam.example', 'a@b.example', '<b>Name</b>', 'http:spam']) {
      expect(validateBookingRequest({ ...valid(), customerName: name })).toMatchObject({ ok: false, field: 'customerName' });
    }
  });

  it('entfernt Zeilenumbrueche aus einzeiligen Feldern (keine Header-Injection)', () => {
    const r = validateBookingRequest({ ...valid(), customerName: 'Erika\r\nBcc: x@example.test' });
    // Name enthaelt danach "@" -> abgelehnt; ohne "@" wird der Umbruch zu Leerzeichen
    expect(r.ok).toBe(false);
    const r2 = validateBookingRequest({ ...valid(), customerName: 'Erika\r\nMustermann' });
    expect(r2.ok && r2.value.customerName).toBe('Erika Mustermann');
  });
});

describe('Buchungsanfrage: Feldpruefung', () => {
  it('prueft Datum und Zeitfenster', () => {
    expect(validateBookingRequest({ ...valid(), date: '2026-02-30' })).toMatchObject({ ok: false, field: 'date' });
    expect(validateBookingRequest({ ...valid(), date: '' })).toMatchObject({ ok: false, field: 'date' });
    expect(validateBookingRequest({ ...valid(), startTime: '18:00', endTime: '08:00' })).toMatchObject({ ok: false, field: 'startTime' });
    expect(validateBookingRequest({ ...valid(), startTime: '8:00' })).toMatchObject({ ok: false, field: 'startTime' });
  });

  it('prueft Name, Telefon, E-Mail und Laengen', () => {
    expect(validateBookingRequest({ ...valid(), customerName: 'E' })).toMatchObject({ ok: false, field: 'customerName' });
    expect(validateBookingRequest({ ...valid(), customerName: 'x'.repeat(LIMITS.name + 1) })).toMatchObject({ ok: false, field: 'customerName' });
    expect(validateBookingRequest({ ...valid(), customerName: 'x'.repeat(LIMITS.name) }).ok).toBe(true);
    expect(validateBookingRequest({ ...valid(), customerPhone: '1234' })).toMatchObject({ ok: false, field: 'customerPhone' });
    expect(validateBookingRequest({ ...valid(), customerPhone: 'call me' })).toMatchObject({ ok: false, field: 'customerPhone' });
    expect(validateBookingRequest({ ...valid(), customerPhone: '0'.repeat(21) })).toMatchObject({ ok: false, field: 'customerPhone' });
    expect(validateBookingRequest({ ...valid(), customerEmail: 'kein-at.example' })).toMatchObject({ ok: false, field: 'customerEmail' });
    expect(validateBookingRequest({ ...valid(), customerEmail: 'a@b.example, c@d.example' })).toMatchObject({ ok: false, field: 'customerEmail' });
    expect(validateBookingRequest({ ...valid(), address: 'x'.repeat(LIMITS.address + 1) })).toMatchObject({ ok: false, field: 'address' });
    expect(validateBookingRequest({ ...valid(), description: 'x'.repeat(LIMITS.description + 1) })).toMatchObject({ ok: false, field: 'description' });
    expect(validateBookingRequest({ ...valid(), description: 'x'.repeat(LIMITS.description) }).ok).toBe(true);
  });

  it('lehnt fehlenden oder kaputten Body ab', () => {
    expect(validateBookingRequest(null)).toMatchObject({ ok: false, reason: 'invalid' });
  });
});

describe('Mengenbegrenzung', () => {
  const zero = { samePhone24h: 0, sameEmail24h: 0, all1h: 0, all24h: 0 };
  it('erlaubt normale Nutzung', () => {
    expect(decideBookingRate(zero)).toEqual({ ok: true });
    expect(decideBookingRate({ ...zero, samePhone24h: BOOKING_RATE_LIMITS.perContact24h - 1 })).toEqual({ ok: true });
  });
  it('begrenzt pro Kontakt und global', () => {
    expect(decideBookingRate({ ...zero, samePhone24h: BOOKING_RATE_LIMITS.perContact24h }).ok).toBe(false);
    expect(decideBookingRate({ ...zero, sameEmail24h: BOOKING_RATE_LIMITS.perContact24h }).ok).toBe(false);
    expect(decideBookingRate({ ...zero, all1h: BOOKING_RATE_LIMITS.global1h }).ok).toBe(false);
    expect(decideBookingRate({ ...zero, all24h: BOOKING_RATE_LIMITS.global24h }).ok).toBe(false);
  });
});
