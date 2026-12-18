/** @type {import('next').NextConfig} */

/*
 * Sicherheits-Header (Paket A1).
 *
 * - Content-Security-Policy zunaechst NUR im Report-Only-Modus: Verstoesse
 *   werden an /api/csp-report gemeldet (Vercel-Logs), aber nichts blockiert.
 *   Erst nach Auswertung der Meldungen auf "Content-Security-Policy" umstellen.
 * - X-Frame-Options SAMEORIGIN gegen Clickjacking, ausgenommen die oeffentliche
 *   Terminbuchung (/termin), damit eine eventuelle Einbettung auf einer anderen
 *   Website nicht bricht.
 */

function supabaseSources() {
  try {
    const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || '');
    return { https: url.origin, wss: `wss://${url.host}` };
  } catch {
    return { https: 'https://*.supabase.co', wss: 'wss://*.supabase.co' };
  }
}

function contentSecurityPolicy() {
  const supa = supabaseSources();
  return [
    "default-src 'self'",
    // Next.js 14 nutzt Inline-Bootstrap-Skripte; eine strikte Nonce-Policy folgt spaeter.
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src 'self' ${supa.https} ${supa.wss}`,
    `media-src 'self' blob: ${supa.https}`,
    "frame-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    'report-uri /api/csp-report',
  ].join('; ');
}

const commonSecurityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self), payment=(), usb=()' },
  { key: 'Content-Security-Policy-Report-Only', value: contentSecurityPolicy() },
];

const nextConfig = {
  reactStrictMode: true,
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      { source: '/:path*', headers: commonSecurityHeaders },
      {
        // Alles ausser /termin und /termin/... darf nur von der eigenen Domain eingebettet werden.
        source: '/((?!termin(?:/|$)).*)',
        headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }],
      },
    ];
  },
};

module.exports = nextConfig;
