import { describe, expect, it } from 'vitest';
import {
  addDays,
  berlinDateOf,
  berlinDayRange,
  berlinOffsetMinutes,
  berlinTimeHHMM,
  berlinToday,
  berlinWallTimeToUtc,
  daysBetween,
  formatDateOnly,
  isValidTime,
  localDateOnly,
  parseDateOnly,
  weekdayOf,
} from '@/lib/booking/berlin-time';

const d = (s: string) => {
  const p = parseDateOnly(s);
  if (!p) throw new Error(`ungueltiges Testdatum ${s}`);
  return p;
};

describe('Kalenderdaten', () => {
  it('akzeptiert nur echte Kalenderdaten im Format YYYY-MM-DD', () => {
    expect(parseDateOnly('2026-12-21')).toEqual({ y: 2026, m: 12, d: 21 });
    expect(parseDateOnly('2028-02-29')).toEqual({ y: 2028, m: 2, d: 29 });
    for (const bad of ['2026-02-29', '2026-13-01', '2026-00-10', '2026-12-32', '21.12.2026', '2026-12-21T00:00:00Z', '', null, undefined, 20261221, '1999-12-31', '2101-01-01']) {
      expect(parseDateOnly(bad as any)).toBeNull();
    }
  });

  it('berechnet alle Wochentage unabhaengig von der Server-Zeitzone', () => {
    // 21.12.2026 = Montag ... 27.12.2026 = Sonntag
    const expected = [1, 2, 3, 4, 5, 6, 0];
    expected.forEach((weekday, i) => {
      expect(weekdayOf(addDays(d('2026-12-21'), i))).toBe(weekday);
    });
    expect(weekdayOf(d('2026-03-29'))).toBe(0); // Sonntag der Zeitumstellung
    expect(weekdayOf(d('2026-10-25'))).toBe(0);
  });

  it('rechnet Tage ueber Monats- und Jahreswechsel', () => {
    expect(formatDateOnly(addDays(d('2026-12-31'), 1))).toBe('2027-01-01');
    expect(formatDateOnly(addDays(d('2028-02-28'), 1))).toBe('2028-02-29');
    expect(daysBetween(d('2026-12-17'), d('2027-06-15'))).toBe(180);
    expect(daysBetween(d('2026-03-28'), d('2026-03-30'))).toBe(2); // ueber Sommerzeit-Umstellung
    expect(daysBetween(d('2026-10-24'), d('2026-10-26'))).toBe(2); // ueber Winterzeit-Umstellung
  });

  it('prueft Uhrzeiten HH:MM', () => {
    expect(isValidTime('08:00')).toBe(true);
    expect(isValidTime('23:59')).toBe(true);
    for (const bad of ['24:00', '8:00', '08:60', '08:00:00', ' 08:00', '', null]) expect(isValidTime(bad as any)).toBe(false);
  });
});

describe('Zeitzone Europe/Berlin inkl. Sommer- und Winterzeit', () => {
  it('kennt den Versatz zu UTC', () => {
    expect(berlinOffsetMinutes(new Date('2026-01-15T12:00:00Z'))).toBe(60);
    expect(berlinOffsetMinutes(new Date('2026-07-15T12:00:00Z'))).toBe(120);
    // Umstellung am 29.03.2026 um 01:00 UTC
    expect(berlinOffsetMinutes(new Date('2026-03-29T00:59:59Z'))).toBe(60);
    expect(berlinOffsetMinutes(new Date('2026-03-29T01:00:00Z'))).toBe(120);
    // Rueckstellung am 25.10.2026 um 01:00 UTC
    expect(berlinOffsetMinutes(new Date('2026-10-25T00:59:59Z'))).toBe(120);
    expect(berlinOffsetMinutes(new Date('2026-10-25T01:00:00Z'))).toBe(60);
  });

  it('wandelt Berliner Wanduhrzeit korrekt in UTC um', () => {
    expect(berlinWallTimeToUtc(d('2026-01-15'), 10, 0).toISOString()).toBe('2026-01-15T09:00:00.000Z');
    expect(berlinWallTimeToUtc(d('2026-07-15'), 10, 0).toISOString()).toBe('2026-07-15T08:00:00.000Z');
    expect(berlinWallTimeToUtc(d('2026-03-29'), 0, 0).toISOString()).toBe('2026-03-28T23:00:00.000Z');
    expect(berlinWallTimeToUtc(d('2026-03-30'), 0, 0).toISOString()).toBe('2026-03-29T22:00:00.000Z');
    expect(berlinWallTimeToUtc(d('2026-10-25'), 0, 0).toISOString()).toBe('2026-10-24T22:00:00.000Z');
    expect(berlinWallTimeToUtc(d('2026-10-26'), 0, 0).toISOString()).toBe('2026-10-25T23:00:00.000Z');
  });

  it('liefert Tagesgrenzen mit 23 bzw. 25 Stunden an den Umstellungstagen', () => {
    const hours = (r: { start: Date; end: Date }) => (r.end.getTime() - r.start.getTime()) / 3_600_000;
    expect(hours(berlinDayRange(d('2026-03-29')))).toBe(23);
    expect(hours(berlinDayRange(d('2026-10-25')))).toBe(25);
    expect(hours(berlinDayRange(d('2026-12-21')))).toBe(24);
    expect(hours(berlinDayRange(d('2026-07-15')))).toBe(24);
  });

  it('ordnet Zeitpunkte kurz vor/nach Mitternacht dem richtigen Berliner Tag zu', () => {
    // 23:30 UTC am 20.12. ist in Berlin bereits der 21.12. (Montag)
    expect(formatDateOnly(berlinDateOf(new Date('2026-12-20T23:30:00Z')))).toBe('2026-12-21');
    expect(formatDateOnly(berlinDateOf(new Date('2026-12-20T22:59:59Z')))).toBe('2026-12-20');
    // Sommer: 22:30 UTC = 00:30 Berlin am Folgetag
    expect(formatDateOnly(berlinDateOf(new Date('2026-07-14T22:30:00Z')))).toBe('2026-07-15');
    expect(formatDateOnly(berlinToday(new Date('2026-12-31T23:00:00Z')))).toBe('2027-01-01');
    expect(berlinTimeHHMM(new Date('2026-12-21T16:59:00Z'))).toBe('17:59');
    expect(berlinTimeHHMM(new Date('2026-07-15T16:59:00Z'))).toBe('18:59');
  });

  it('liest das Kalenderdatum des Browsers ohne UTC-Umrechnung (Ursache von F-01)', () => {
    // Lokale Mitternacht im Browser; toISOString() wuerde in Berlin den Vortag liefern.
    const localMidnight = new Date(2026, 11, 21, 0, 0, 0);
    expect(localDateOnly(localMidnight)).toBe('2026-12-21');
  });
});
