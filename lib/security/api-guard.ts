import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getAccessForCurrentUser, type AccessInfo } from '@/lib/access';

/**
 * Einheitliche Rechtepruefung fuer API-Routen.
 *
 * Jede Route ruft genau eine dieser Funktionen auf und gibt bei `ok: false`
 * die vorbereitete Antwort zurueck. Fehler bei der Pruefung (z. B. Datenbank
 * nicht erreichbar) fuehren zu einer Ablehnung (fail-closed), nie zu Zugriff.
 *
 *   const guard = await requireApproved();
 *   if (!guard.ok) return guard.response;
 *   const { access } = guard;
 */

export type GuardResult =
  | { ok: true; access: AccessInfo }
  | { ok: false; response: NextResponse };

export interface SessionUser {
  id: string;
  email: string;
  name: string;
}

export type SessionResult =
  | { ok: true; user: SessionUser }
  | { ok: false; response: NextResponse };

function deny(status: 401 | 403 | 503, error: string): { ok: false; response: NextResponse } {
  return {
    ok: false,
    response: NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } }),
  };
}

/** Angemeldet UND vom Administrator freigegeben (Rolle egal). */
export async function requireApproved(): Promise<GuardResult> {
  let access: AccessInfo | null;
  try {
    access = await getAccessForCurrentUser();
  } catch (e: any) {
    console.error('Rechtepruefung fehlgeschlagen:', e?.message);
    return deny(503, 'Zugriffsprüfung derzeit nicht möglich. Bitte später erneut versuchen.');
  }
  if (!access) return deny(401, 'Nicht angemeldet');
  if (access.status !== 'APPROVED') return deny(403, 'Kein Zugriff');
  return { ok: true, access };
}

/** Angemeldet, freigegeben UND Administrator. */
export async function requireAdmin(): Promise<GuardResult> {
  const guard = await requireApproved();
  if (!guard.ok) return guard;
  if (guard.access.role !== 'ADMIN') return deny(403, 'Nur für Administratoren');
  return guard;
}

/**
 * Nur eine gueltige Supabase-Sitzung (unabhaengig von der Freigabe).
 * Legt KEINEN AppUser-Datensatz an. Fuer Registrierungs-Hilfsrouten.
 */
export async function requireSession(): Promise<SessionResult> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase.auth.getUser();
    const user = data?.user;
    if (error || !user?.email) return deny(401, 'Nicht angemeldet');
    const meta: any = user.user_metadata || {};
    return {
      ok: true,
      user: {
        id: user.id,
        email: user.email.toLowerCase(),
        name: String(meta.name || meta.full_name || ''),
      },
    };
  } catch (e: any) {
    console.error('Sitzungspruefung fehlgeschlagen:', e?.message);
    return deny(503, 'Sitzungsprüfung derzeit nicht möglich. Bitte später erneut versuchen.');
  }
}

/** Positive Ganzzahl-ID aus einem Routen-Parameter, sonst null. */
export function parseId(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const s = String(value).trim();
  if (!/^[0-9]{1,10}$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 && n <= 2147483647 ? n : null;
}

/**
 * Liest einen JSON-Body mit Groessenlimit. Gibt null zurueck, wenn der Body
 * fehlt, zu gross oder kein gueltiges JSON-Objekt ist.
 */
export async function readJsonBody(request: Request, maxBytes = 64 * 1024): Promise<Record<string, any> | null> {
  try {
    const declared = Number(request.headers.get('content-length') || '0');
    if (declared > maxBytes) return null;
    const text = await request.text();
    if (!text || text.length > maxBytes) return null;
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, any>;
  } catch {
    return null;
  }
}

export function badRequest(error: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, ...(extra || {}) }, { status: 400 });
}
