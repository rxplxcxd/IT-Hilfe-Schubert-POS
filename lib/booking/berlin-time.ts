/**
 * Datums-Hilfen fuer die Terminbuchung in der Zeitzone Europe/Berlin.
 *
 * Grundsatz: Ein Buchungstag ist ein reines Kalenderdatum "YYYY-MM-DD".
 * Wochentag und Tagesgrenzen werden unabhaengig von der Zeitzone des
 * Servers (Vercel: UTC) und des Browsers berechnet. Gespeichert wird wie
 * bisher Mitternacht Berlin als Zeitpunkt (kompatibel zu Altdaten).
 *
 * Bewusst ohne Node-spezifische Importe (auch im Browser nutzbar).
 */

export const BERLIN_TZ = 'Europe/Berlin';

export interface DateParts {
  y: number;
  m: number; // 1-12
  d: number; // 1-31
}

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Prueft "YYYY-MM-DD" auf ein echtes Kalenderdatum. */
export function parseDateOnly(value: unknown): DateParts | null {
  if (typeof value !== 'string') return null;
  const match = DATE_ONLY_RE.exec(value.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return { y, m, d };
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatDateOnly(p: DateParts): string {
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

/** Wochentag eines Kalenderdatums: 0 = Sonntag ... 6 = Samstag. */
export function weekdayOf(p: DateParts): number {
  return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
}

export function addDays(p: DateParts, days: number): DateParts {
  const t = new Date(Date.UTC(p.y, p.m - 1, p.d + days));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** Ganze Tage zwischen zwei Kalenderdaten (b - a). */
export function daysBetween(a: DateParts, b: DateParts): number {
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
}

const partsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: BERLIN_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** Wanduhrzeit in Berlin fuer einen Zeitpunkt. */
export function berlinWallClock(instant: Date): DateParts & { hh: number; mi: number; ss: number } {
  const parts = partsFormatter.formatToParts(instant);
  const val = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { y: val('year'), m: val('month'), d: val('day'), hh: val('hour') % 24, mi: val('minute'), ss: val('second') };
}

/** Abstand Berlin - UTC in Minuten zu einem Zeitpunkt (60 im Winter, 120 im Sommer). */
export function berlinOffsetMinutes(instant: Date): number {
  const w = berlinWallClock(instant);
  const asUtc = Date.UTC(w.y, w.m - 1, w.d, w.hh, w.mi, w.ss);
  const exact = Math.floor(instant.getTime() / 1000) * 1000;
  return Math.round((asUtc - exact) / 60_000);
}

/** Zeitpunkt (UTC) fuer eine Berliner Wanduhrzeit. */
export function berlinWallTimeToUtc(p: DateParts, hh = 0, mi = 0): Date {
  const guess = Date.UTC(p.y, p.m - 1, p.d, hh, mi);
  const first = berlinOffsetMinutes(new Date(guess));
  let result = guess - first * 60_000;
  const second = berlinOffsetMinutes(new Date(result));
  if (second !== first) result = guess - second * 60_000;
  return new Date(result);
}

/** Tagesgrenzen eines Berliner Kalendertages: [start, end) als UTC-Zeitpunkte. */
export function berlinDayRange(p: DateParts): { start: Date; end: Date } {
  return { start: berlinWallTimeToUtc(p), end: berlinWallTimeToUtc(addDays(p, 1)) };
}

/** Berliner Kalenderdatum eines Zeitpunkts. */
export function berlinDateOf(instant: Date): DateParts {
  const w = berlinWallClock(instant);
  return { y: w.y, m: w.m, d: w.d };
}

/** Heutiges Datum in Berlin. */
export function berlinToday(now: Date = new Date()): DateParts {
  return berlinDateOf(now);
}

/** Aktuelle Berliner Uhrzeit als "HH:MM". */
export function berlinTimeHHMM(now: Date = new Date()): string {
  const w = berlinWallClock(now);
  return `${pad(w.hh)}:${pad(w.mi)}`;
}

/** Kalenderdatum aus einem lokalen Date-Objekt des Browsers (ohne UTC-Umrechnung). */
export function localDateOnly(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidTime(value: unknown): value is string {
  return typeof value === 'string' && TIME_RE.test(value);
}
