/**
 * Globale Test-Einrichtung:
 * - synthetische Umgebungsvariablen (keine echten Schluessel),
 * - Datenbank, Supabase, E-Mail, PDF und Google werden ersetzt,
 * - Netzwerkzugriffe (fetch) sind gesperrt.
 * Es werden keine echten E-Mails versendet und keine echten Daten gelesen.
 */
import { beforeEach, vi } from 'vitest';
import { resetState, state } from './state';

process.env.APP_SIGNING_SECRET = 'test-only-signing-secret-0123456789-abcdefghijklmnopqrstuv';
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test-project.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key-not-real-0123456789';
process.env.NEXT_PUBLIC_APP_URL = 'https://www.ithilfeschubert.xyz';
delete process.env.SUPABASE_STORAGE_BUCKET;
delete process.env.RESEND_API_KEY;
delete process.env.VERCEL_ENV;
delete process.env.PREVIEW_ALLOW_OUTBOUND_EMAIL;
delete process.env.CRON_SECRET;
delete process.env.GOOGLE_GMAIL_CLIENT_ID;
delete process.env.GOOGLE_GMAIL_CLIENT_SECRET;

vi.mock('@/lib/prisma', async () => {
  const m = await import('./fake-prisma');
  return { prisma: m.fakePrisma };
});

vi.mock('@/lib/supabase/server', async () => {
  const { state: s } = await import('./state');
  return {
    createClient: () => ({
      auth: {
        getUser: async () => ({ data: { user: s.sessionUser }, error: s.sessionUser ? null : { message: 'Auth session missing!' } }),
      },
    }),
  };
});

vi.mock('@/lib/supabase/admin', async () => {
  const { state: s } = await import('./state');
  const record = (target: 'storage' | 'auth', op: string) =>
    (...args: any[]) => {
      (target === 'storage' ? s.storageCalls : s.authAdminCalls).push({ op, args });
      if (op === 'getPublicUrl') {
        return { data: { publicUrl: `https://test-project.supabase.co/storage/v1/object/public/uploads/${args[0]}` } };
      }
      return Promise.resolve({ data: { signedUrl: 'https://test-project.supabase.co/signed', path: args[0], user: { id: 'x' } }, error: null });
    };
  const bucket = {
    createSignedUploadUrl: record('storage', 'createSignedUploadUrl'),
    getPublicUrl: record('storage', 'getPublicUrl'),
    createSignedUrl: record('storage', 'createSignedUrl'),
    remove: record('storage', 'remove'),
    upload: record('storage', 'upload'),
  };
  return {
    supabaseAdmin: {
      storage: { from: () => bucket },
      auth: {
        admin: {
          createUser: record('auth', 'createUser'),
          updateUserById: record('auth', 'updateUserById'),
          deleteUser: record('auth', 'deleteUser'),
          listUsers: async () => ({ data: { users: [] }, error: null }),
        },
      },
    },
  };
});

vi.mock('@/lib/email', async () => {
  const { state: s } = await import('./state');
  const { assertOutboundEmailAllowed } = await import('@/lib/security/outbound');
  return {
    sendEmail: async (opts: any) => {
      // Wie lib/email.ts: zuerst die Preview-Sperre (siehe tests/unit/outbound.test.ts).
      assertOutboundEmailAllowed('resend');
      s.emails.push(opts);
      return { id: 'test-mail' };
    },
  };
});

vi.mock('@/lib/pdf/render', () => ({
  renderInvoicePdf: async () => Buffer.from('%PDF-test'),
  renderOrderPdf: async () => Buffer.from('%PDF-test'),
}));

vi.mock('next/headers', () => ({
  headers: () => new Headers(),
  cookies: () => ({ getAll: () => [], get: () => undefined, set: () => undefined }),
}));

vi.mock('googleapis', async () => {
  const { state: s } = await import('./state');
  const blocked = (name: string): any =>
    new Proxy(function () {}, {
      get: (_t, key) => (key === 'then' ? undefined : blocked(`${name}.${String(key)}`)),
      apply: () => {
        s.googleCalls.push(name);
        throw new Error(`Google-API in Tests gesperrt (${name})`);
      },
      construct: () => {
        s.googleCalls.push(name);
        throw new Error(`Google-API in Tests gesperrt (${name})`);
      },
    });
  return { google: blocked('google') };
});

globalThis.fetch = (async (...args: any[]) => {
  state.fetchCalls.push(args);
  throw new Error('Netzwerkzugriffe sind in Tests gesperrt');
}) as any;

beforeEach(() => {
  resetState();
});
