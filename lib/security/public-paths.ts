/**
 * Oeffentlich (ohne Login) erreichbare Pfade fuer die Middleware.
 * Edge-kompatibel: keine Node-Importe.
 *
 * Alles, was hier nicht steht, erfordert eine Anmeldung. Die API-Routen
 * pruefen Rolle und Freigabestatus zusaetzlich selbst.
 */

const INVITE_PAGE_RE = /^\/invite\/[A-Za-z0-9_-]{20,200}$/;
const PUBLIC_ACCEPT_RE = /^\/api\/quotes\/\d{1,10}\/public-accept$/;

export function isPublicRequest(pathname: string, method: string, searchParams: URLSearchParams): boolean {
  if (pathname === '/login' || pathname === '/register') return true;
  if (pathname === '/impressum' || pathname === '/datenschutz') return true;
  if (pathname === '/termin' || pathname.startsWith('/termin/')) return true;
  if (INVITE_PAGE_RE.test(pathname)) return true;

  if (pathname === '/api/timeslots' && method === 'GET') return true;
  if (pathname === '/api/appointments') {
    if (method === 'POST') return true;
    return method === 'GET' && searchParams.get('public') === 'true';
  }
  if (PUBLIC_ACCEPT_RE.test(pathname) && (method === 'GET' || method === 'POST')) return true;
  if (pathname === '/api/users/invite' && method === 'GET') return true;
  if (pathname === '/api/auth/accept-invite' && method === 'POST') return true;
  if (pathname === '/api/csp-report' && method === 'POST') return true;
  return false;
}
