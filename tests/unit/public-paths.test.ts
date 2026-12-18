import { describe, expect, it } from 'vitest';
import { isPublicRequest } from '@/lib/security/public-paths';

const pub = (path: string, method = 'GET') => {
  const url = new URL(path, 'https://www.ithilfeschubert.xyz');
  return isPublicRequest(url.pathname, method, url.searchParams);
};

describe('Oeffentliche Pfade der Middleware', () => {
  it('laesst nur die vorgesehenen Seiten und Schnittstellen ohne Login zu', () => {
    for (const p of ['/login', '/register', '/impressum', '/datenschutz', '/termin', '/termin/ma?nr=1', '/invite/abcdefghijklmnopqrstuvwxyz012345']) {
      expect(pub(p), p).toBe(true);
    }
    expect(pub('/api/timeslots')).toBe(true);
    expect(pub('/api/appointments?public=true&date=2026-12-21')).toBe(true);
    expect(pub('/api/appointments', 'POST')).toBe(true);
    expect(pub('/api/quotes/42/public-accept?t=x')).toBe(true);
    expect(pub('/api/quotes/42/public-accept', 'POST')).toBe(true);
    expect(pub('/api/users/invite?token=x')).toBe(true);
    expect(pub('/api/auth/accept-invite', 'POST')).toBe(true);
    expect(pub('/api/csp-report', 'POST')).toBe(true);
  });

  it('schuetzt alles andere (S-01, S-03, F-02)', () => {
    const protectedRequests: [string, string][] = [
      ['/', 'GET'],
      ['/api/appointments', 'GET'], // S-01: Terminliste
      ['/api/appointments?status=OFFEN', 'GET'],
      ['/api/appointments?public=1', 'GET'],
      ['/api/appointments', 'PUT'],
      ['/api/appointments/5', 'PATCH'],
      ['/api/appointments/5', 'DELETE'],
      ['/api/timeslots', 'POST'],
      ['/api/timeslots/1', 'DELETE'],
      ['/api/users/invite', 'POST'],
      ['/api/auth/accept-invite', 'GET'],
      ['/api/quotes/42/accept', 'POST'],
      ['/api/quotes/42/public-accept/x', 'GET'],
      ['/api/quotes/abc/public-accept', 'GET'],
      ['/api/quotes/42/public-accept', 'DELETE'],
      ['/api/settings', 'GET'],
      ['/api/customers', 'GET'],
      ['/api/cron/ticket-reminders', 'GET'],
      ['/api/csp-report', 'GET'],
      ['/invite/kurz', 'GET'],
      ['/termine', 'GET'],
      ['/login2', 'GET'],
      ['/api/auth/register', 'POST'],
      ['/api/employees/public', 'GET'],
    ];
    for (const [p, m] of protectedRequests) expect(pub(p, m), `${m} ${p}`).toBe(false);
  });
});
