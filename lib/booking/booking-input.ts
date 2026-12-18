import { type DateParts, berlinDateOf, isValidTime, parseDateOnly } from './berlin-time';
import { singleLine } from '@/lib/security/html';

/**
 * Pruefung der oeffentlichen Buchungsanfrage (POST /api/appointments).
 * Reine Funktion ohne Datenbankzugriff, damit sie vollstaendig testbar ist.
 */

/** Mindestdauer zwischen Start der Terminauswahl und Absenden (Bot-Schutz). */
export const MIN_FILL_MS = 3000;

export const LIMITS = {
  name: 80,
  phone: 40,
  email: 254,
  address: 200,
  description: 2000,
} as const;

export interface BookingRequest {
  date: DateParts;
  startTime: string;
  endTime: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  address: string;
  description: string;
}

export type BookingValidation =
  | { ok: true; value: BookingRequest }
  | { ok: false; error: string; field?: string; reason: 'invalid' | 'spam' | 'reload' };

const GENERIC_REJECT = 'Die Anfrage konnte nicht verarbeitet werden. Bitte rufen Sie uns an.';
const EMAIL_RE = /^[^\s@<>"'(),;:]+@[^\s@<>"'(),;:]+\.[A-Za-z]{2,}$/;
const PHONE_RE = /^[+0-9()\/.\-\s]+$/;
const NAME_FORBIDDEN_RE = /(:\/\/|www\.|@|<|>|https?:)/i;

function multiline(value: unknown, max: number): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, max + 1);
}

/** Akzeptiert "YYYY-MM-DD" und (fuer noch offene alte Browser-Tabs) einen ISO-Zeitpunkt. */
export function parseBookingDate(value: unknown): DateParts | null {
  const plain = parseDateOnly(value);
  if (plain) return plain;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value.trim())) {
    const instant = new Date(value.trim());
    if (!Number.isNaN(instant.getTime())) return berlinDateOf(instant);
  }
  return null;
}

export function validateBookingRequest(body: Record<string, any> | null): BookingValidation {
  if (!body) return { ok: false, reason: 'invalid', error: 'Ungültige Anfrage.' };

  // Honeypot: fuer Menschen unsichtbares Feld, das leer bleiben muss.
  if (typeof body.hp === 'string' && body.hp.trim() !== '') {
    return { ok: false, reason: 'spam', error: GENERIC_REJECT };
  }

  // Ausfuellzeit (vom Browser gemessen). Fehlt sie, stammt die Anfrage nicht
  // aus der aktuellen Buchungsseite (z. B. alter Browser-Tab oder Skript).
  const fillMs = Number(body.fillMs);
  if (body.fillMs === undefined || body.fillMs === null || !Number.isFinite(fillMs)) {
    return { ok: false, reason: 'reload', error: 'Bitte laden Sie die Seite neu und senden Sie die Anfrage erneut.' };
  }
  if (fillMs < MIN_FILL_MS) {
    return { ok: false, reason: 'spam', error: 'Das ging etwas zu schnell. Bitte prüfen Sie Ihre Angaben und senden Sie die Anfrage erneut.' };
  }

  const date = parseBookingDate(body.date);
  if (!date) return { ok: false, reason: 'invalid', field: 'date', error: 'Bitte wählen Sie ein gültiges Datum.' };

  if (!isValidTime(body.startTime) || !isValidTime(body.endTime) || body.startTime >= body.endTime) {
    return { ok: false, reason: 'invalid', field: 'startTime', error: 'Bitte wählen Sie ein gültiges Zeitfenster.' };
  }

  const customerName = singleLine(body.customerName, LIMITS.name + 1);
  if (customerName.length < 2) {
    return { ok: false, reason: 'invalid', field: 'customerName', error: 'Bitte geben Sie Ihren Namen ein.' };
  }
  if (customerName.length > LIMITS.name || NAME_FORBIDDEN_RE.test(customerName)) {
    return { ok: false, reason: 'invalid', field: 'customerName', error: `Bitte geben Sie nur Ihren Namen ein (max. ${LIMITS.name} Zeichen, keine Links).` };
  }

  const customerPhone = singleLine(body.customerPhone, LIMITS.phone + 1);
  const phoneDigits = customerPhone.replace(/\D/g, '').length;
  if (customerPhone.length > LIMITS.phone || !PHONE_RE.test(customerPhone) || phoneDigits < 5 || phoneDigits > 20) {
    return { ok: false, reason: 'invalid', field: 'customerPhone', error: 'Bitte geben Sie eine gültige Telefonnummer ein.' };
  }

  const customerEmail = singleLine(body.customerEmail, LIMITS.email + 1);
  if (customerEmail && (customerEmail.length > LIMITS.email || !EMAIL_RE.test(customerEmail))) {
    return { ok: false, reason: 'invalid', field: 'customerEmail', error: 'Bitte prüfen Sie Ihre E-Mail-Adresse.' };
  }

  const address = singleLine(body.address, LIMITS.address + 1);
  if (address.length > LIMITS.address) {
    return { ok: false, reason: 'invalid', field: 'address', error: `Die Adresse ist zu lang (max. ${LIMITS.address} Zeichen).` };
  }

  const description = multiline(body.description, LIMITS.description);
  if (description.length > LIMITS.description) {
    return { ok: false, reason: 'invalid', field: 'description', error: `Die Beschreibung ist zu lang (max. ${LIMITS.description} Zeichen).` };
  }

  return {
    ok: true,
    value: {
      date,
      startTime: body.startTime,
      endTime: body.endTime,
      customerName,
      customerPhone,
      customerEmail,
      address,
      description,
    },
  };
}
