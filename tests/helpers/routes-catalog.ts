import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from './route';

/**
 * Katalog aller API-Route-Handler (app/api/** /route.ts) fuer die Rechte-Matrix.
 * Die Liste wird aus dem Dateisystem erzeugt: neue Routen werden automatisch
 * mitgeprueft und muessen ggf. bewusst als oeffentlich eingetragen werden.
 */

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return walk(p);
    return e.name === 'route.ts' ? [p] : [];
  });
}

export const ROUTE_FILES = walk(path.join(REPO_ROOT, 'app/api'))
  .map((f) => path.relative(REPO_ROOT, f).split(path.sep).join('/'))
  .sort();

export function exportedMethods(file: string): string[] {
  const src = fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
  return METHODS.filter((m) => new RegExp(`export\\s+(async\\s+)?function\\s+${m}\\b|export\\s+const\\s+${m}\\b`).test(src));
}

export interface Handler {
  file: string;
  method: string;
  key: string;
}

export const HANDLERS: Handler[] = ROUTE_FILES.flatMap((file) =>
  exportedMethods(file).map((method) => ({ file, method, key: `${method} ${file}` })),
);

/**
 * Handler, die bewusst ohne Freigabe erreichbar sind. Ihr Verhalten wird in
 * tests/routes/public-handlers.test.ts einzeln geprueft.
 */
export const OPEN_BY_DESIGN: Record<string, string> = {
  'GET app/api/timeslots/route.ts': 'Oeffentliche Buchungsseite: Zeitfenster',
  'POST app/api/appointments/route.ts': 'Oeffentliche Buchungsanfrage',
  'GET app/api/quotes/[id]/public-accept/route.ts': 'Angebotslink mit signiertem Token',
  'POST app/api/quotes/[id]/public-accept/route.ts': 'Angebotsannahme mit signiertem Token',
  'GET app/api/users/invite/route.ts': 'Einladungslink (Token-Pruefung)',
  'POST app/api/auth/accept-invite/route.ts': 'Einladung annehmen (Token-Pruefung)',
  'POST app/api/csp-report/route.ts': 'CSP-Berichte des Browsers',
  'GET app/api/cron/ticket-reminders/route.ts': 'Cron (Bearer-Secret)',
  'POST app/api/cron/ticket-reminders/route.ts': 'Cron (Bearer-Secret)',
  'GET app/api/version/route.ts': 'Versionsnummer der App',
  'GET app/api/auth/access/route.ts': 'Eigener Freigabestatus',
  'POST app/api/auth/register/route.ts': 'Eigenes Wartekonto anlegen',
  'POST app/api/notify/new-user/route.ts': 'Benachrichtigung zum eigenen Wartekonto',
  'GET app/api/gmail/callback/route.ts': 'OAuth-Rueckruf mit signiertem state',
};

/** Nur fuer Administratoren. */
export const ADMIN_ONLY = new Set([
  'GET app/api/admin/backup/route.ts',
  'GET app/api/admin/db-usage/route.ts',
  'POST app/api/admin/factory-reset/route.ts',
  'GET app/api/audit-log/route.ts',
  'GET app/api/users/route.ts',
  'GET app/api/users/[id]/route.ts',
  'PATCH app/api/users/[id]/route.ts',
  'DELETE app/api/users/[id]/route.ts',
  'GET app/api/users/[id]/documents/route.ts',
  'POST app/api/users/[id]/documents/route.ts',
  'GET app/api/users/[id]/documents/[docId]/route.ts',
  'DELETE app/api/users/[id]/documents/[docId]/route.ts',
  'POST app/api/users/invite/route.ts',
]);

export function paramsFor(file: string, value = '4242'): Record<string, string> {
  const params: Record<string, string> = {};
  for (const m of file.matchAll(/\[([^\]]+)\]/g)) params[m[1]] = value;
  return params;
}

export function urlFor(file: string, query = '', value = '4242'): string {
  const p = file.replace(/^app/, '').replace(/\/route\.ts$/, '').replace(/\[[^\]]+\]/g, value);
  return `https://www.ithilfeschubert.xyz${p}${query}`;
}

/** Plausibler Body, der bei fehlender Rechtepruefung zu Schreibzugriffen fuehren wuerde. */
export const GENERIC_BODY = {
  id: 4242,
  name: 'Test Name',
  firstName: 'Test',
  lastName: 'Kunde',
  email: 'neu@example.test',
  phone: '0301234567',
  address: 'Teststrasse 1',
  role: 'ADMIN',
  status: 'APPROVED',
  customerId: 4242,
  orderId: 4242,
  workLogId: 4242,
  invoiceId: 4242,
  subject: 'Test',
  description: 'Test',
  body: 'Test',
  notes: 'Test',
  title: 'Test',
  price: 1,
  amount: 1,
  quantity: 1,
  total: 1,
  date: '2026-12-21',
  dueDate: '2026-12-21',
  startTime: '08:00',
  endTime: '18:00',
  dayOfWeek: 1,
  active: true,
  to: 'kunde@example.test',
  fileName: 'foto.jpg',
  contentType: 'image/jpeg',
  isPublic: true,
  filePath: 'public/uploads/1765000000000-foto.jpg',
  fileUrl: 'https://test-project.supabase.co/storage/v1/object/public/uploads/public/uploads/1765000000000-foto.jpg',
  url: 'https://test-project.supabase.co/storage/v1/object/public/uploads/public/uploads/1765000000000-foto.jpg',
  items: [{ name: 'Test', quantity: 1, unitPrice: 1, total: 1 }],
  paymentMethod: 'BAR',
  confirm: 'RESET',
  confirmation: 'WERKSEINSTELLUNGEN',
  config: { widgets: [] },
  gmailId: 'test',
  ids: [4242],
  done: true,
};
