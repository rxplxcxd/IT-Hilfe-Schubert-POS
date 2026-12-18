import { describe, expect, it } from 'vitest';
import { callRoute } from '../helpers/route';
import { callsOf, setPersona, state, writes } from '../helpers/state';

const PRESIGNED = 'app/api/upload/presigned/route.ts';
const COMPLETE = 'app/api/upload/complete/route.ts';
const WL_PHOTOS = 'app/api/worklogs/[id]/photos/route.ts';
const ORDER_PHOTOS = 'app/api/orders/[id]/photos/route.ts';
const TICKETS = 'app/api/tickets/route.ts';
const MESSAGES = 'app/api/tickets/[id]/messages/route.ts';

const PATH = 'public/uploads/1765000000000-foto.jpg';
const OWN_URL = `https://test-project.supabase.co/storage/v1/object/public/uploads/${PATH}`;

/** Beleg/Ticket gehoert dem angemeldeten Mitarbeiter (id 14). */
function ownRecords() {
  for (const model of ['workLog', 'order']) {
    state.overrides[`${model}.findUnique`] = () => ({ id: 4242, customer: { ownerId: 14 } });
  }
  state.overrides['ticket.findUnique'] = () => ({ id: 4242, createdById: 14, subject: 'Test', ticketNumber: 'T-1', status: 'OFFEN' });
}

describe('S-13: Signierte Upload-URLs', () => {
  it('Mitarbeiter: oeffentlicher Upload mit serverseitigem Pfad', async () => {
    setPersona('employee');
    const res = await callRoute(PRESIGNED, 'POST', { body: { fileName: '../../etc/passwd foto.jpg', contentType: 'image/jpeg', isPublic: true } });
    expect(res.status).toBe(200);
    expect(res.json.cloud_storage_path).toMatch(/^public\/uploads\/\d{13}-[A-Za-z0-9._-]+$/);
    expect(res.json.cloud_storage_path).not.toContain('..');
    expect(res.json.cloud_storage_path).not.toContain('/etc/');
    // Der erzeugte Pfad besteht die Pruefung beim Abschluss des Uploads.
    const done = await callRoute(COMPLETE, 'POST', { body: { cloud_storage_path: res.json.cloud_storage_path, isPublic: true } });
    expect(done.status).toBe(200);
  });

  it('private Uploads (Personalakte) nur fuer Administratoren', async () => {
    setPersona('employee');
    const res = await callRoute(PRESIGNED, 'POST', { body: { fileName: 'vertrag.pdf', contentType: 'application/pdf', isPublic: false } });
    expect(res.status).toBe(403);
    expect(state.storageCalls).toHaveLength(0);
    setPersona('admin');
    const ok = await callRoute(PRESIGNED, 'POST', { body: { fileName: 'vertrag.pdf', contentType: 'application/pdf' } });
    expect(ok.status).toBe(200);
    expect(ok.json.cloud_storage_path).toMatch(/^uploads\/\d{13}-/);
  });

  it.each([
    ['seite.html', 'text/html'],
    ['bild.svg', 'image/svg+xml'],
    ['bild.png', 'image/svg+xml'],
    ['skript.js', 'application/javascript'],
    ['x.xhtml', 'application/octet-stream'],
  ])('sperrt ausfuehrbare Typen: %s (%s)', async (fileName, contentType) => {
    setPersona('admin');
    const res = await callRoute(PRESIGNED, 'POST', { body: { fileName, contentType, isPublic: true } });
    expect(res.status).toBe(400);
    expect(state.storageCalls).toHaveLength(0);
  });

  it('Abschluss nur fuer oeffentliche Pfade, keine signierten Links auf private Dateien', async () => {
    setPersona('employee');
    expect((await callRoute(COMPLETE, 'POST', { body: { cloud_storage_path: PATH, isPublic: true } })).status).toBe(200);
    for (const body of [
      { cloud_storage_path: 'uploads/1765000000000-vertrag.pdf', isPublic: true },
      { cloud_storage_path: 'uploads/1765000000000-vertrag.pdf', isPublic: false },
      { cloud_storage_path: 'public/uploads/../uploads/1765000000000-vertrag.pdf', isPublic: true },
    ]) {
      const res = await callRoute(COMPLETE, 'POST', { body });
      expect([400, 403], JSON.stringify(body)).toContain(res.status);
    }
    expect(state.storageCalls.filter((c) => c.op === 'createSignedUrl')).toHaveLength(0);
  });
});

describe('S-18: Fotos an Arbeitsberichten und Auftraegen', () => {
  it('nur Dateien aus dem eigenen Speicher, passend zum Pfad', async () => {
    setPersona('employee');
    ownRecords();
    const ok = await callRoute(WL_PHOTOS, 'POST', { params: { id: '4242' }, body: { fileUrl: OWN_URL, filePath: PATH, caption: 'Vorher' } });
    expect(ok.status).toBeLessThan(300);
    expect(callsOf('workLogPhoto', 'create')[0].args.data).toMatchObject({ workLogId: 4242, fileUrl: OWN_URL, filePath: PATH, isPublic: true });
    state.calls = [];
    for (const body of [
      { fileUrl: 'https://evil.example/x.jpg', filePath: PATH },
      { fileUrl: 'javascript:alert(1)', filePath: PATH },
      { fileUrl: OWN_URL, filePath: 'uploads/1765000000000-vertrag.pdf' },
      { fileUrl: OWN_URL.replace('foto', 'anderes'), filePath: PATH },
    ]) {
      const res = await callRoute(WL_PHOTOS, 'POST', { params: { id: '4242' }, body });
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    const foreignUrl = await callRoute(ORDER_PHOTOS, 'POST', { params: { id: '4242' }, body: { url: 'https://evil.example/x.jpg', filePath: PATH, photoType: 'VORHER' } });
    expect(foreignUrl.status).toBe(400);
    expect(writes()).toHaveLength(0);
    // Unbekannter Foto-Typ wird nicht gespeichert, sondern durch den Standardwert ersetzt.
    const typed = await callRoute(ORDER_PHOTOS, 'POST', { params: { id: '4242' }, body: { url: OWN_URL, filePath: PATH, photoType: '<script>' } });
    expect(typed.status).toBeLessThan(300);
    expect(callsOf('orderPhoto', 'create')[0].args.data.photoType).toBe('ARBEIT');
  });

  it('Loeschen nur innerhalb des eigenen Belegs (keine fremden Foto-IDs)', async () => {
    setPersona('employee');
    ownRecords();
    state.overrides['workLogPhoto.deleteMany'] = (args) => ({ count: args.where.workLogId === 4242 && args.where.id === 5 ? 1 : 0 });
    const foreign = await callRoute(WL_PHOTOS, 'DELETE', { url: 'https://www.ithilfeschubert.xyz/api/worklogs/4242/photos?photoId=6', params: { id: '4242' } });
    expect(foreign.status).toBe(404);
    expect(callsOf('workLogPhoto', 'deleteMany')[0].args.where).toEqual({ id: 6, workLogId: 4242 });

    state.overrides['orderPhoto.findFirst'] = (args) => (args.where.orderId === 4242 && args.where.id === 7 ? { id: 7, orderId: 4242, filePath: 'uploads/1765000000000-vertrag.pdf' } : null);
    const notMine = await callRoute(ORDER_PHOTOS, 'DELETE', { url: 'https://www.ithilfeschubert.xyz/api/orders/4242/photos?photoId=8', params: { id: '4242' } });
    expect(notMine.status).toBe(404);
    const privatePath = await callRoute(ORDER_PHOTOS, 'DELETE', { url: 'https://www.ithilfeschubert.xyz/api/orders/4242/photos?photoId=7', params: { id: '4242' } });
    expect(privatePath.status).toBe(200);
    // Datei ausserhalb des oeffentlichen Upload-Ordners wird nicht im Speicher geloescht
    expect(state.storageCalls.filter((c) => c.op === 'remove')).toHaveLength(0);
  });
});

describe('S-18: Ticket-Anhaenge', () => {
  it('nur Anhaenge aus dem eigenen Speicher', async () => {
    setPersona('employee');
    ownRecords();
    for (const attachments of [
      [{ url: 'https://evil.example/x.jpg', filePath: PATH }],
      [{ url: 'javascript:alert(1)', filePath: PATH }],
      'kein-array',
    ]) {
      const t = await callRoute(TICKETS, 'POST', { body: { subject: 'Drucker', description: 'Test', attachments } });
      expect(t.status, JSON.stringify(attachments)).toBe(400);
      const m = await callRoute(MESSAGES, 'POST', { params: { id: '4242' }, body: { body: 'Antwort', attachments } });
      expect(m.status, JSON.stringify(attachments)).toBe(400);
    }
    expect(writes()).toHaveLength(0);
    const ok = await callRoute(TICKETS, 'POST', { body: { subject: 'Drucker', description: 'Test', attachments: [{ url: OWN_URL, filePath: PATH, kind: 'image' }] } });
    expect(ok.status).toBeLessThan(300);
  });

  it('Betreff ohne Zeilenumbrueche, Laengenbegrenzung', async () => {
    setPersona('employee');
    expect((await callRoute(TICKETS, 'POST', { body: { subject: 'x'.repeat(301), description: 'Test' } })).status).toBe(400);
    const res = await callRoute(TICKETS, 'POST', { body: { subject: 'Hallo\r\nBcc: x@example.test', description: 'Test' } });
    expect(res.status).toBeLessThan(300);
    expect(callsOf('ticket', 'create')[0].args.data.subject).toBe('Hallo Bcc: x@example.test');
  });
});
