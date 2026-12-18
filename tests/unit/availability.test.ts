import { describe, expect, it } from 'vitest';
import { parseDateOnly, addDays } from '@/lib/booking/berlin-time';
import { checkBookableDate, computeAvailableSlots, rangesOverlap, BOOKING_HORIZON_DAYS } from '@/lib/booking/availability';

const d = (s: string) => parseDateOnly(s)!;

// Oeffnungszeiten wie in der Produktion festgestellt: Mo-Fr 08-18, Sa 10-14, So geschlossen
const SLOTS = [
  { id: 1, dayOfWeek: 1, startTime: '08:00', endTime: '18:00', active: true },
  { id: 2, dayOfWeek: 2, startTime: '08:00', endTime: '18:00', active: true },
  { id: 3, dayOfWeek: 3, startTime: '08:00', endTime: '18:00', active: true },
  { id: 4, dayOfWeek: 4, startTime: '08:00', endTime: '18:00', active: true },
  { id: 5, dayOfWeek: 5, startTime: '08:00', endTime: '18:00', active: true },
  { id: 6, dayOfWeek: 6, startTime: '10:00', endTime: '14:00', active: true },
  { id: 7, dayOfWeek: 6, startTime: '15:00', endTime: '16:00', active: false },
];
const TODAY = d('2026-12-17'); // Donnerstag

describe('Ueberschneidung von Zeitfenstern', () => {
  it('erkennt Ueberschneidungen (halboffene Intervalle)', () => {
    expect(rangesOverlap({ startTime: '08:00', endTime: '10:00' }, { startTime: '09:00', endTime: '11:00' })).toBe(true);
    expect(rangesOverlap({ startTime: '08:00', endTime: '10:00' }, { startTime: '10:00', endTime: '11:00' })).toBe(false);
    expect(rangesOverlap({ startTime: '08:00', endTime: '18:00' }, { startTime: '12:00', endTime: '13:00' })).toBe(true);
  });
  it('behandelt Altdaten ohne Endzeit ueber gleiche Startzeit', () => {
    expect(rangesOverlap({ startTime: '08:00', endTime: '' }, { startTime: '08:00', endTime: '18:00' })).toBe(true);
    expect(rangesOverlap({ startTime: '09:00', endTime: null }, { startTime: '08:00', endTime: '18:00' })).toBe(false);
  });
});

describe('Buchbare Tage', () => {
  it('lehnt Vergangenheit und zu weit entfernte Tage ab', () => {
    expect(checkBookableDate(addDays(TODAY, -1), TODAY)).toBe('past');
    expect(checkBookableDate(TODAY, TODAY)).toBe('ok');
    expect(checkBookableDate(addDays(TODAY, BOOKING_HORIZON_DAYS), TODAY)).toBe('ok');
    expect(checkBookableDate(addDays(TODAY, BOOKING_HORIZON_DAYS + 1), TODAY)).toBe('too_far');
  });
});

describe('Freie Termine je Wochentag (F-01)', () => {
  const ids = (date: string, booked: any[] = [], now = '00:00', today = TODAY) =>
    computeAvailableSlots(SLOTS, booked, d(date), today, now).map((s) => s.id);

  it('Montag bis Freitag liefern das Fenster 08-18', () => {
    expect(ids('2026-12-21')).toEqual([1]); // Montag (vorher faelschlich 0 Termine)
    expect(ids('2026-12-22')).toEqual([2]);
    expect(ids('2026-12-23')).toEqual([3]);
    expect(ids('2026-12-24')).toEqual([4]);
    expect(ids('2026-12-25')).toEqual([5]);
  });

  it('Samstag liefert 10-14 (nicht die Freitagszeiten) und keine inaktiven Fenster', () => {
    const sat = computeAvailableSlots(SLOTS, [], d('2026-12-26'), TODAY, '00:00');
    expect(sat.map((s) => [s.startTime, s.endTime])).toEqual([['10:00', '14:00']]);
  });

  it('Sonntag ist geschlossen', () => {
    expect(ids('2026-12-27')).toEqual([]);
  });

  it('funktioniert an den Tagen nach der Zeitumstellung', () => {
    const today = d('2026-03-20');
    expect(computeAvailableSlots(SLOTS, [], d('2026-03-30'), today, '00:00').map((s) => s.id)).toEqual([1]);
    expect(computeAvailableSlots(SLOTS, [], d('2026-03-28'), today, '00:00').map((s) => s.id)).toEqual([6]);
    const autumn = d('2026-10-20');
    expect(computeAvailableSlots(SLOTS, [], d('2026-10-26'), autumn, '00:00').map((s) => s.id)).toEqual([1]);
    expect(computeAvailableSlots(SLOTS, [], d('2026-10-24'), autumn, '00:00').map((s) => s.id)).toEqual([6]);
  });

  it('blendet belegte Fenster aus', () => {
    expect(ids('2026-12-21', [{ startTime: '08:00', endTime: '18:00' }])).toEqual([]);
    expect(ids('2026-12-21', [{ startTime: '12:00', endTime: '13:00' }])).toEqual([]);
    expect(ids('2026-12-21', [{ startTime: '18:00', endTime: '19:00' }])).toEqual([1]);
  });

  it('zeigt heute nur Fenster, deren Ende noch nicht erreicht ist', () => {
    const monday = d('2026-12-21');
    expect(computeAvailableSlots(SLOTS, [], monday, monday, '17:59').map((s) => s.id)).toEqual([1]);
    expect(computeAvailableSlots(SLOTS, [], monday, monday, '18:00').map((s) => s.id)).toEqual([]);
  });

  it('liefert nichts fuer Vergangenheit oder jenseits des Buchungshorizonts', () => {
    expect(ids('2026-12-14')).toEqual([]);
    expect(ids('2027-12-20')).toEqual([]);
  });
});
