import { type DateParts, daysBetween, weekdayOf } from './berlin-time';

/** Wie weit im Voraus online gebucht werden kann (Spam-Schutz, anpassbar). */
export const BOOKING_HORIZON_DAYS = 180;

/** Status, die einen Termin belegen. */
export const ACTIVE_APPOINTMENT_STATUSES = ['OFFEN', 'BESTAETIGT'] as const;

export interface SlotLike {
  id: number;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  active?: boolean;
}

export interface TimeRange {
  startTime: string;
  endTime?: string | null;
}

/**
 * Ueberschneiden sich zwei Zeitfenster ("HH:MM", halboffen [start, end))?
 * Fehlt bei einem Altdatensatz das Ende, zaehlt die gleiche Startzeit als belegt.
 */
export function rangesOverlap(a: TimeRange, b: TimeRange): boolean {
  const aEnd = a.endTime && a.endTime > a.startTime ? a.endTime : null;
  const bEnd = b.endTime && b.endTime > b.startTime ? b.endTime : null;
  if (!aEnd || !bEnd) return a.startTime === b.startTime;
  return a.startTime < bEnd && b.startTime < aEnd;
}

export type DateCheck = 'ok' | 'past' | 'too_far';

export function checkBookableDate(date: DateParts, today: DateParts, horizonDays = BOOKING_HORIZON_DAYS): DateCheck {
  const diff = daysBetween(today, date);
  if (diff < 0) return 'past';
  if (diff > horizonDays) return 'too_far';
  return 'ok';
}

/**
 * Freie Zeitfenster eines Tages.
 * - nur aktive Fenster des passenden Wochentags,
 * - ohne Fenster, die sich mit bestehenden aktiven Terminen ueberschneiden,
 * - am heutigen Tag nur Fenster, deren Ende noch nicht erreicht ist.
 */
export function computeAvailableSlots<T extends SlotLike>(
  slots: T[],
  booked: TimeRange[],
  date: DateParts,
  today: DateParts,
  nowHHMM: string,
): T[] {
  if (checkBookableDate(date, today) !== 'ok') return [];
  const weekday = weekdayOf(date);
  const isToday = daysBetween(today, date) === 0;
  return slots
    .filter((s) => s.active !== false && s.dayOfWeek === weekday)
    .filter((s) => !isToday || s.endTime > nowHHMM)
    .filter((s) => !booked.some((b) => rangesOverlap(s, b)))
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}
