/**
 * Mengenbegrenzung fuer oeffentliche Buchungsanfragen, berechnet aus den
 * vorhandenen Termin-Datensaetzen (keine neue Tabelle, keine Migration).
 * Ergaenzend empfohlen: Rate-Limit-Regel in der Vercel-Firewall (pro IP).
 */

export const BOOKING_RATE_LIMITS = {
  perContact24h: 3, // gleiche Telefonnummer bzw. gleiche E-Mail in 24 Stunden
  global1h: 20, // alle Online-Anfragen in 1 Stunde
  global24h: 60, // alle Online-Anfragen in 24 Stunden
} as const;

export interface BookingCounts {
  samePhone24h: number;
  sameEmail24h: number;
  all1h: number;
  all24h: number;
}

export type RateDecision = { ok: true } | { ok: false; error: string };

export function decideBookingRate(c: BookingCounts, limits = BOOKING_RATE_LIMITS): RateDecision {
  if (c.samePhone24h >= limits.perContact24h || c.sameEmail24h >= limits.perContact24h) {
    return { ok: false, error: 'Sie haben bereits mehrere Anfragen gesendet. Wir melden uns bei Ihnen – bei Eile rufen Sie uns bitte an.' };
  }
  if (c.all1h >= limits.global1h || c.all24h >= limits.global24h) {
    return { ok: false, error: 'Derzeit gehen sehr viele Anfragen ein. Bitte versuchen Sie es später erneut oder rufen Sie uns an.' };
  }
  return { ok: true };
}
