import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
// Bewusst relativer Import (kein "@/"-Alias): Vercel-Projekte ohne
// Next.js-Framework-Preset buendeln die Middleware separat und loesen
// tsconfig-Pfadaliase dabei nicht auf ("referencing unsupported modules").
import { isPublicRequest } from './lib/security/public-paths';

/**
 * Schuetzt die gesamte App per Supabase-Login.
 * Oeffentlich erreichbar bleiben: Login/Registrierung, Impressum/Datenschutz,
 * die oeffentliche Terminbuchung (/termin), Einladungslinks (/invite/<token>)
 * sowie der signierte Angebots-Annahme-Link.
 *
 * Fail-closed: Ist die Anmeldepruefung nicht moeglich (Konfiguration fehlt,
 * unerwarteter Fehler), werden geschuetzte Bereiche gesperrt statt
 * freigegeben. Oeffentliche Seiten bleiben erreichbar.
 */

function unavailable(request: NextRequest): NextResponse {
  if (request.nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Anmeldung derzeit nicht möglich. Bitte später erneut versuchen.' }, { status: 503 });
  }
  return new NextResponse(
    '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Vorübergehend nicht verfügbar</title></head>' +
      '<body style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',sans-serif;padding:40px 20px;text-align:center;color:#0f172a">' +
      '<h1 style="font-size:20px">Anmeldung vorübergehend nicht verfügbar</h1>' +
      '<p style="color:#64748b">Bitte versuchen Sie es in einigen Minuten erneut.</p></body></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  );
}

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request: { headers: request.headers } });

  const { pathname, searchParams } = request.nextUrl;
  const method = request.method;
  const isAuthPage = pathname === '/login' || pathname === '/register';
  const isPublic = isPublicRequest(pathname, method, searchParams);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Ohne Konfiguration keine Anmeldepruefung moeglich: nur oeffentliche Bereiche.
  if (!supabaseUrl || !supabaseAnonKey) {
    console.error('Supabase-Umgebungsvariablen fehlen (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).');
    return isPublic ? response : unavailable(request);
  }

  let user = null;
  try {
    const supabase = createServerClient(
      supabaseUrl,
      supabaseAnonKey,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
            response = NextResponse.next({ request: { headers: request.headers } });
            cookiesToSet.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, options)
            );
          },
        },
      }
    );

    const result = await supabase.auth.getUser();
    user = result.data.user;
  } catch (err) {
    // Unerwarteter Fehler: geschuetzte Bereiche sperren (fail-closed).
    console.error('Middleware Auth-Fehler:', err);
    return isPublic ? response : unavailable(request);
  }

  // Nicht eingeloggt & geschuetzte Seite -> zum Login
  if (!user && !isPublic) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.search = '';
    loginUrl.searchParams.set('redirect', pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Eingeloggt & auf Login/Registrierung -> zur App
  if (user && isAuthPage) {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = '/';
    homeUrl.search = '';
    return NextResponse.redirect(homeUrl);
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Alle Pfade ausser statischen Assets:
     */
    '/((?!_next/static|_next/image|favicon.ico|favicon.svg|manifest.json|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
