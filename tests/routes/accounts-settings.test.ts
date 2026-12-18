import { describe, expect, it } from 'vitest';
import { callRoute } from '../helpers/route';
import { callsOf, PERSONAS, setPersona, setSessionEmail, state, writes } from '../helpers/state';
import { SENTINEL } from '../helpers/fake-prisma';

const REGISTER = 'app/api/auth/register/route.ts';
const ACCESS = 'app/api/auth/access/route.ts';
const INVITE = 'app/api/users/invite/route.ts';
const ACCEPT = 'app/api/auth/accept-invite/route.ts';
const SETTINGS = 'app/api/settings/route.ts';
const INVITE_TOKEN = PERSONAS.invited.inviteToken!;

describe('S-03: Registrierung', () => {
  it('ohne Sitzung -> 401, nichts angelegt', async () => {
    const res = await callRoute(REGISTER, 'POST', { body: { email: 'admin@example.test' } });
    expect(res.status).toBe(401);
    expect(writes()).toHaveLength(0);
  });

  it('nutzt nur die Adresse der Sitzung und legt ein Wartekonto an', async () => {
    setSessionEmail('Neu@Example.test');
    const res = await callRoute(REGISTER, 'POST', { body: { email: 'admin@example.test', role: 'ADMIN', status: 'APPROVED', name: 'Neue Person' } });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ ok: true, status: 'PENDING', role: 'EMPLOYEE' });
    const create = callsOf('appUser', 'create');
    expect(create).toHaveLength(1);
    expect(create[0].args.data).toMatchObject({ email: 'neu@example.test', role: 'EMPLOYEE', status: 'PENDING' });
    // Inhaber wird informiert (Testpostfach, kein Versand)
    expect(state.emails.map((m) => m.to)).toEqual(['inhaber@example.test']);
  });

  it('eingeladene Konten werden durch Registrierung/Login NICHT freigeschaltet', async () => {
    setPersona('invited');
    const reg = await callRoute(REGISTER, 'POST', { body: {} });
    expect(reg.json).toMatchObject({ status: 'INVITED' });
    const acc = await callRoute(ACCESS, 'GET');
    expect(acc.json).toMatchObject({ authenticated: true, status: 'INVITED' });
    expect(writes()).toHaveLength(0);
  });

  it('Login-Status ohne Sitzung', async () => {
    const res = await callRoute(ACCESS, 'GET');
    expect(res.json).toEqual({ authenticated: false });
  });

  it('erster Login nach E-Mail-Bestaetigung legt Wartekonto an und informiert den Inhaber', async () => {
    setSessionEmail('bestaetigt@example.test');
    const res = await callRoute(ACCESS, 'GET');
    expect(res.json).toMatchObject({ authenticated: true, status: 'PENDING', role: 'EMPLOYEE' });
    expect(callsOf('appUser', 'create')).toHaveLength(1);
    expect(state.emails.map((m) => m.to)).toEqual(['inhaber@example.test']);
  });
});

describe('Einladungen', () => {
  it('Token-Pruefung ohne Datenpreisgabe', async () => {
    const base = 'https://www.ithilfeschubert.xyz/api/users/invite';
    expect((await callRoute(INVITE, 'GET', { url: base })).status).toBe(400);
    const bad = await callRoute(INVITE, 'GET', { url: `${base}?token=${encodeURIComponent("x' OR 1=1 --")}` });
    expect(bad.status).toBe(404);
    expect(callsOf('appUser')).toHaveLength(0);
    expect((await callRoute(INVITE, 'GET', { url: `${base}?token=unbekanntesTokenFuerTests_0123456789` })).status).toBe(404);
    const ok = await callRoute(INVITE, 'GET', { url: `${base}?token=${INVITE_TOKEN}` });
    expect(ok.status).toBe(200);
    expect(ok.json).toEqual({ email: PERSONAS.invited.email, name: PERSONAS.invited.name });
  });

  it('abgelaufene Einladung -> 410', async () => {
    state.appUsers.find((u) => u.id === PERSONAS.invited.id)!.inviteExpiresAt = new Date('2020-01-01T00:00:00Z');
    const res = await callRoute(INVITE, 'GET', { url: `https://www.ithilfeschubert.xyz/api/users/invite?token=${INVITE_TOKEN}` });
    expect(res.status).toBe(410);
    const acc = await callRoute(ACCEPT, 'POST', { body: { token: INVITE_TOKEN, password: 'geheim-123' } });
    expect(acc.status).toBe(410);
    expect(state.authAdminCalls).toHaveLength(0);
    expect(writes()).toHaveLength(0);
  });

  it('Annahme nur mit gueltigem Token', async () => {
    for (const body of [{}, { token: 'x' }, { token: "'; DROP TABLE x; --", password: 'geheim-123' }, { token: 'unbekanntesTokenFuerTests_0123456789', password: 'geheim-123' }]) {
      const res = await callRoute(ACCEPT, 'POST', { body });
      expect([400, 404], JSON.stringify(body)).toContain(res.status);
    }
    expect((await callRoute(ACCEPT, 'POST', { body: { token: INVITE_TOKEN, password: '123' } })).status).toBe(400);
    expect(state.authAdminCalls).toHaveLength(0);
    expect(writes()).toHaveLength(0);
  });

  it('gueltige Einladung aktiviert genau dieses Konto', async () => {
    const res = await callRoute(ACCEPT, 'POST', { body: { token: INVITE_TOKEN, password: 'geheim-123' } });
    expect(res.status).toBe(200);
    expect(state.authAdminCalls.map((c) => c.op)).toEqual(['createUser']);
    expect(state.authAdminCalls[0].args[0]).toMatchObject({ email: PERSONAS.invited.email, email_confirm: true });
    const upd = callsOf('appUser', 'update');
    expect(upd[0].args).toMatchObject({ where: { id: PERSONAS.invited.id }, data: { status: 'APPROVED', inviteToken: null } });
  });
});

describe('S-04: Einstellungen ohne Geheimnisse', () => {
  it('Mitarbeiter erhalten nur Firmendaten', async () => {
    setPersona('employee');
    const res = await callRoute(SETTINGS, 'GET');
    expect(res.status).toBe(200);
    expect(res.text).not.toContain(SENTINEL);
    for (const key of ['resendApiKey', 'googleClientSecret', 'revolutSecretKey', 'googleClientId', 'resendApiKeyConfigured']) {
      expect(res.json, key).not.toHaveProperty(key);
    }
    expect(res.json.isAdmin).toBe(false);
  });

  it('Administratoren erhalten nur Status und Maske, nie den Wert', async () => {
    setPersona('admin');
    const res = await callRoute(SETTINGS, 'GET');
    expect(res.status).toBe(200);
    expect(res.text).not.toContain(SENTINEL);
    expect(res.json.resendApiKeyConfigured).toBe(true);
    expect(res.json.googleClientSecret).toMatch(/^•+$/);
    expect(res.json.revolutSecretKey).toMatch(/^•+$/);
    expect(res.json).not.toHaveProperty('resendApiKey');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('Mitarbeiter aendern nur eigene Kontaktdaten, nie Firmendaten oder Schluessel', async () => {
    setPersona('employee');
    const res = await callRoute(SETTINGS, 'PUT', {
      body: { companyName: 'Boese GmbH', iban: 'DE99', resendApiKey: 're_neu', ownerName: 'Test Mitarbeiter', street: 'Weg 1', zip: '12345', city: 'Stadt', phone: '0301' },
    });
    expect(res.status).toBe(200);
    expect(callsOf('settings', 'upsert')).toHaveLength(0);
    const upd = callsOf('appUser', 'update');
    expect(upd).toHaveLength(1);
    expect(upd[0].args.where).toEqual({ id: PERSONAS.employee.id });
    expect(Object.keys(upd[0].args.data).sort()).toEqual(['contactCity', 'contactPhone', 'contactStreet', 'contactZip', 'name']);
  });

  it('maskierte Werte ueberschreiben gespeicherte Schluessel nicht', async () => {
    setPersona('admin');
    await callRoute(SETTINGS, 'PUT', { body: { companyName: 'Testfirma', googleClientSecret: '••••••••', revolutSecretKey: '••••', resendApiKey: '' } });
    const update = callsOf('settings', 'upsert')[0].args.update;
    expect(update).not.toHaveProperty('googleClientSecret');
    expect(update).not.toHaveProperty('revolutSecretKey');
    expect(update).not.toHaveProperty('resendApiKey');
    state.calls = [];
    await callRoute(SETTINGS, 'PUT', { body: { companyName: 'Testfirma', googleClientSecret: ' GOCSPX-neu\n' } });
    expect(callsOf('settings', 'upsert')[0].args.update.googleClientSecret).toBe('GOCSPX-neu');
  });

  it('lehnt zu lange Felder und javascript:-Logos ab', async () => {
    setPersona('admin');
    expect((await callRoute(SETTINGS, 'PUT', { body: { companyName: 'x'.repeat(201) } })).status).toBe(400);
    await callRoute(SETTINGS, 'PUT', { body: { companyName: 'Testfirma', logoUrl: 'javascript:alert(1)' } });
    expect(callsOf('settings', 'upsert')[0].args.update.logoPath).toBe('');
  });
});
