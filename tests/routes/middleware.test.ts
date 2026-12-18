import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({ mode: 'anon' as 'anon' | 'user' | 'throw' }));

vi.mock('@supabase/ssr', () => ({
  createServerClient: () => {
    if (h.mode === 'throw') throw new Error('Supabase nicht erreichbar');
    return {
      auth: {
        getUser: async () => ({ data: { user: h.mode === 'user' ? { id: 'u1', email: 'mitarbeiter@example.test' } : null }, error: null }),
      },
    };
  },
}));

import { middleware } from '@/middleware';

const call = (path: string, method = 'GET') => middleware(new NextRequest(`https://www.ithilfeschubert.xyz${path}`, { method }));
const passes = (res: Response) => res.headers.get('x-middleware-next') === '1';
const SAVED_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;

afterEach(() => {
  h.mode = 'anon';
  process.env.NEXT_PUBLIC_SUPABASE_URL = SAVED_URL;
});

describe('S-09: Middleware', () => {
  it('nicht angemeldet: API 401, Seiten zum Login mit internem Ruecksprung', async () => {
    h.mode = 'anon';
    const api = await call('/api/appointments');
    expect(api.status).toBe(401);
    const page = await call('/kunden?next=https://evil.example');
    expect(page.status).toBe(307);
    const loc = new URL(page.headers.get('location')!);
    expect(loc.pathname).toBe('/login');
    expect(loc.searchParams.get('redirect')).toBe('/kunden');
    expect(loc.search).not.toContain('evil');
  });

  it('oeffentliche Bereiche bleiben erreichbar', async () => {
    h.mode = 'anon';
    for (const [p, m] of [
      ['/termin', 'GET'],
      ['/api/appointments?public=true&date=2026-12-21', 'GET'],
      ['/api/appointments', 'POST'],
      ['/api/quotes/42/public-accept?t=x', 'GET'],
      ['/login', 'GET'],
    ]) {
      expect(passes(await call(p, m)), `${m} ${p}`).toBe(true);
    }
  });

  it('fail-closed bei Fehlern der Anmeldepruefung', async () => {
    h.mode = 'throw';
    const api = await call('/api/customers');
    expect(api.status).toBe(503);
    const page = await call('/');
    expect(page.status).toBe(503);
    expect(await page.text()).toContain('nicht verfügbar');
    expect(passes(await call('/termin'))).toBe(true);
  });

  it('fail-closed bei fehlender Konfiguration', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    expect((await call('/api/customers')).status).toBe(503);
    expect((await call('/einstellungen')).status).toBe(503);
    expect(passes(await call('/termin'))).toBe(true);
  });

  it('angemeldet: App erreichbar, Login-Seite leitet zur App', async () => {
    h.mode = 'user';
    expect(passes(await call('/api/customers'))).toBe(true);
    const login = await call('/login?redirect=//evil.example');
    expect(login.status).toBe(307);
    expect(new URL(login.headers.get('location')!).pathname).toBe('/');
  });
});
