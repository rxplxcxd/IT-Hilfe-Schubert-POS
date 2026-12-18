import crypto from 'crypto';

/**
 * HMAC-Signaturen fuer Links und OAuth-"state" (ohne Datenbankspalte).
 *
 * Schluesselquelle (in dieser Reihenfolge, nur serverseitig):
 *   1. APP_SIGNING_SECRET (empfohlen, mind. 32 Zeichen)
 *   2. SUPABASE_SERVICE_ROLE_KEY (vorhandenes Server-Geheimnis)
 * Aus der Quelle wird je Verwendungszweck per HKDF-SHA256 ein eigener
 * Schluessel abgeleitet. Beim Pruefen werden alle verfuegbaren Quellen
 * akzeptiert, damit das spaetere Setzen von APP_SIGNING_SECRET bereits
 * versendete Links nicht ungueltig macht.
 *
 * Ist keine Quelle gesetzt, wird nichts signiert und nichts akzeptiert
 * (fail-closed).
 */

const HKDF_SALT = Buffer.from('it-hilfe-schubert-pos/signed-token/v1', 'utf8');

function keySources(): Buffer[] {
  const sources: Buffer[] = [];
  const explicit = (process.env.APP_SIGNING_SECRET || '').trim();
  if (explicit.length >= 32) sources.push(Buffer.from(explicit, 'utf8'));
  const service = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (service.length >= 20) sources.push(Buffer.from(service, 'utf8'));
  return sources;
}

function deriveKey(source: Buffer, purpose: string): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', source, HKDF_SALT, Buffer.from(purpose, 'utf8'), 32));
}

function hmac(key: Buffer, message: string): string {
  return crypto.createHmac('sha256', key).update(message, 'utf8').digest('base64url');
}

export function isSigningConfigured(): boolean {
  return keySources().length > 0;
}

/** Signiert `message` fuer den Zweck `purpose`. Wirft, wenn kein Schluessel vorhanden ist. */
export function sign(purpose: string, message: string): string {
  const [primary] = keySources();
  if (!primary) throw new Error('SIGNING_KEY_MISSING');
  return hmac(deriveKey(primary, purpose), message);
}

/** Prueft eine Signatur in konstanter Zeit gegen alle verfuegbaren Schluessel. */
export function verify(purpose: string, message: string, signature: string): boolean {
  if (typeof signature !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(signature)) return false;
  const given = Buffer.from(signature, 'utf8');
  let ok = false;
  for (const source of keySources()) {
    const expected = Buffer.from(hmac(deriveKey(source, purpose), message), 'utf8');
    if (expected.length === given.length && crypto.timingSafeEqual(expected, given)) ok = true;
  }
  return ok;
}

/* ------------------------------------------------------------------------
 * Angebotsannahme: Token im Link /api/quotes/<id>/public-accept?t=<token>
 * Format: v1.<ablauf-unix-sekunden>.<signatur>
 * ---------------------------------------------------------------------- */

const QUOTE_PURPOSE = 'quote-accept/v1';
export const QUOTE_TOKEN_TTL_SECONDS = 90 * 24 * 60 * 60; // 90 Tage

export function createQuoteToken(quoteId: number, nowMs = Date.now(), ttlSeconds = QUOTE_TOKEN_TTL_SECONDS): string {
  const exp = Math.floor(nowMs / 1000) + ttlSeconds;
  return `v1.${exp}.${sign(QUOTE_PURPOSE, `${quoteId}.${exp}`)}`;
}

export type QuoteTokenCheck = 'valid' | 'missing' | 'invalid' | 'expired';

export function checkQuoteToken(quoteId: number, token: string | null | undefined, nowMs = Date.now()): QuoteTokenCheck {
  if (!token) return 'missing';
  const parts = String(token).split('.');
  if (parts.length !== 3 || parts[0] !== 'v1' || !/^[0-9]{9,12}$/.test(parts[1])) return 'invalid';
  const exp = Number(parts[1]);
  if (!verify(QUOTE_PURPOSE, `${quoteId}.${exp}`, parts[2])) return 'invalid';
  if (exp * 1000 < nowMs) return 'expired';
  return 'valid';
}

/* ------------------------------------------------------------------------
 * Gmail-OAuth: "state" bindet den Rueckruf an den angemeldeten Nutzer.
 * Format: v1.<userId>.<ablauf-unix-sekunden>.<signatur>
 * ---------------------------------------------------------------------- */

const OAUTH_PURPOSE = 'gmail-oauth-state/v1';
const OAUTH_TTL_SECONDS = 15 * 60;

export function createOAuthState(userId: number, nowMs = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + OAUTH_TTL_SECONDS;
  return `v1.${userId}.${exp}.${sign(OAUTH_PURPOSE, `${userId}.${exp}`)}`;
}

/** true nur, wenn der state gueltig, nicht abgelaufen und fuer genau diesen Nutzer ist. */
export function verifyOAuthState(state: string | null | undefined, expectedUserId: number, nowMs = Date.now()): boolean {
  if (!state) return false;
  const parts = String(state).split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return false;
  if (!/^[0-9]{1,10}$/.test(parts[1]) || !/^[0-9]{9,12}$/.test(parts[2])) return false;
  const userId = Number(parts[1]);
  const exp = Number(parts[2]);
  if (userId !== expectedUserId) return false;
  if (!verify(OAUTH_PURPOSE, `${userId}.${exp}`, parts[3])) return false;
  return exp * 1000 >= nowMs;
}
