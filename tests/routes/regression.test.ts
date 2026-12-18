import { describe, expect, it } from 'vitest';
import { callRoute } from '../helpers/route';
import { callsOf, setPersona, state } from '../helpers/state';

/**
 * Regressionstests: bestehende Kassenfunktionen fuer berechtigte Nutzer
 * funktionieren weiterhin (Rechte wurden verschaerft, nicht entfernt).
 */

function ownCustomer() {
  state.overrides['customer.findUnique'] = (args) => (args.where.id === 7 ? { id: 7, ownerId: 14, firstName: 'Erika', lastName: 'Mustermann' } : null);
}

describe('Mitarbeiter (freigegeben)', () => {
  it('legt Kunden an (Besitzer = angemeldeter Mitarbeiter)', async () => {
    setPersona('employee');
    const res = await callRoute('app/api/customers/route.ts', 'POST', { body: { firstName: 'Erika', lastName: 'Mustermann', phone: '0301234567', email: 'erika@example.test' } });
    expect(res.status).toBeLessThan(300);
    expect(callsOf('customer', 'create')[0].args.data.ownerId).toBe(14);
  });

  it('sieht nur eigene Kunden', async () => {
    setPersona('employee');
    const res = await callRoute('app/api/customers/route.ts', 'GET');
    expect(res.status).toBe(200);
    expect(JSON.stringify(callsOf('customer', 'findMany')[0].args.where)).toContain('"ownerId":14');
  });

  it('erstellt Angebot und Rechnung fuer eigene Kunden', async () => {
    setPersona('employee');
    ownCustomer();
    const items = [{ name: 'PC-Reinigung', quantity: 1, unitPrice: 49.9, productId: null }];
    const quote = await callRoute('app/api/quotes/route.ts', 'POST', { body: { customerId: 7, items } });
    expect(quote.status, quote.text).toBeLessThan(300);
    expect(callsOf('quote', 'create')).toHaveLength(1);
    const invoice = await callRoute('app/api/invoices/route.ts', 'POST', { body: { customerId: 7, items, paymentMethod: 'BAR' } });
    expect(invoice.status, invoice.text).toBeLessThan(300);
    expect(callsOf('invoice', 'create')).toHaveLength(1);
  });

  it('erfasst Ausgaben (Besitzer = angemeldeter Mitarbeiter)', async () => {
    setPersona('employee');
    const res = await callRoute('app/api/expenses/route.ts', 'POST', { body: { description: 'Kabel', amount: '9.99', category: 'Material' } });
    expect(res.status).toBeLessThan(300);
    expect(callsOf('expense', 'create')[0].args.data).toMatchObject({ ownerId: 14, amount: 9.99 });
  });

  it('pflegt Produkte, Zeitfenster und Terminstatus (gemeinsame Bereiche)', async () => {
    setPersona('employee');
    expect((await callRoute('app/api/products/route.ts', 'POST', { body: { name: 'Fernwartung', price: 30, unit: 'Std.' } })).status).toBeLessThan(300);
    expect((await callRoute('app/api/timeslots/route.ts', 'POST', { body: { dayOfWeek: 6, startTime: '10:00', endTime: '14:00' } })).status).toBeLessThan(300);
    const upd = await callRoute('app/api/appointments/[id]/route.ts', 'PUT', { params: { id: '4242' }, body: { status: 'BESTAETIGT' } });
    expect(upd.status).toBeLessThan(300);
    expect(callsOf('appointment', 'update')[0].args).toMatchObject({ where: { id: 4242 }, data: { status: 'BESTAETIGT' } });
    expect((await callRoute('app/api/appointments/[id]/route.ts', 'PUT', { params: { id: '4242' }, body: { status: 'GELOESCHT' } })).status).toBe(400);
  });

  it('Dashboard, Statistik und Benachrichtigungen laden', async () => {
    setPersona('employee');
    for (const route of ['app/api/dashboard/route.ts', 'app/api/stats/route.ts', 'app/api/notifications/summary/route.ts', 'app/api/profile/status/route.ts', 'app/api/profile/widget/route.ts']) {
      const res = await callRoute(route, 'GET');
      expect(res.status, route).toBe(200);
    }
  });

  it('Onboarding speichert eigene Daten', async () => {
    setPersona('employee');
    const res = await callRoute('app/api/profile/self-onboarding/route.ts', 'PUT', { body: { contactStreet: 'Weg 1', contactZip: '12345', contactCity: 'Stadt', contactPhone: '0301' } });
    expect(res.status).toBe(200);
    expect(callsOf('appUser', 'update')[0].args.where).toEqual({ id: 14 });
    expect((await callRoute('app/api/profile/onboarding-done/route.ts', 'POST')).status).toBe(200);
  });
});

describe('Administrator', () => {
  it('sieht alle Kunden und die Benutzerliste', async () => {
    setPersona('admin');
    const res = await callRoute('app/api/customers/route.ts', 'GET');
    expect(res.status).toBe(200);
    expect(JSON.stringify(callsOf('customer', 'findMany')[0].args.where ?? {})).not.toContain('ownerId');
    expect((await callRoute('app/api/users/route.ts', 'GET')).status).toBe(200);
  });

  it('laedt Mitarbeiter ein (Einladungsmail nur im Testpostfach)', async () => {
    setPersona('admin');
    const res = await callRoute('app/api/users/invite/route.ts', 'POST', { body: { name: 'Neue Kollegin', email: 'kollegin@example.test' } });
    expect(res.status).toBe(200);
    expect(callsOf('appUser', 'create')[0].args.data).toMatchObject({ email: 'kollegin@example.test', status: 'INVITED', role: 'EMPLOYEE' });
    expect(state.emails.map((m) => m.to)).toEqual(['kollegin@example.test']);
  });

  it('privater Upload (Personalakte) und Backup', async () => {
    setPersona('admin');
    expect((await callRoute('app/api/upload/presigned/route.ts', 'POST', { body: { fileName: 'vertrag.pdf', contentType: 'application/pdf' } })).status).toBe(200);
    const backup = await callRoute('app/api/admin/backup/route.ts', 'GET');
    expect(backup.status).toBe(200);
    expect(backup.text).not.toContain('SENTINEL_LEAK_7f3a_resend_secret');
    expect(backup.text).not.toContain('SENTINEL_LEAK_7f3a_google_secret');
    expect(backup.text).not.toContain('SENTINEL_LEAK_7f3a_revolut_secret');
  });
});
