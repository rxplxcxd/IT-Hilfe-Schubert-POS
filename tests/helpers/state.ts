/**
 * Gemeinsamer Zustand fuer die gemockten Module (Datenbank, Supabase, E-Mail).
 * Ausschliesslich synthetische Testdaten.
 */

export type PersonaName = 'anonymous' | 'pending' | 'rejected' | 'invited' | 'employee' | 'admin';

export interface FakeAppUser {
  id: number;
  email: string;
  name: string;
  role: 'ADMIN' | 'EMPLOYEE';
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'INVITED';
  employeeNo: number | null;
  inviteToken?: string | null;
  inviteExpiresAt?: Date | null;
}

export const PERSONAS: Record<Exclude<PersonaName, 'anonymous'>, FakeAppUser> = {
  pending: { id: 11, email: 'wartend@example.test', name: 'Test Wartend', role: 'EMPLOYEE', status: 'PENDING', employeeNo: 11 },
  rejected: { id: 12, email: 'abgelehnt@example.test', name: 'Test Abgelehnt', role: 'EMPLOYEE', status: 'REJECTED', employeeNo: 12 },
  invited: { id: 13, email: 'eingeladen@example.test', name: 'Test Eingeladen', role: 'EMPLOYEE', status: 'INVITED', employeeNo: 13, inviteToken: 'inviteTokenForTests_0123456789abcdefghijklmn', inviteExpiresAt: new Date('2099-01-01T00:00:00Z') },
  employee: { id: 14, email: 'mitarbeiter@example.test', name: 'Test Mitarbeiter', role: 'EMPLOYEE', status: 'APPROVED', employeeNo: 14 },
  admin: { id: 15, email: 'admin@example.test', name: 'Test Admin', role: 'ADMIN', status: 'APPROVED', employeeNo: 1 },
};

export interface PrismaCall {
  model: string;
  op: string;
  args: any;
}

export const state = {
  persona: 'anonymous' as PersonaName,
  sessionUser: null as null | { id: string; email: string; user_metadata: Record<string, unknown> },
  appUsers: [] as FakeAppUser[],
  calls: [] as PrismaCall[],
  emails: [] as any[],
  storageCalls: [] as { op: string; args: any[] }[],
  authAdminCalls: [] as { op: string; args: any[] }[],
  fetchCalls: [] as any[],
  googleCalls: [] as string[],
  overrides: {} as Record<string, (args: any) => any>,
};

export function resetState(): void {
  state.persona = 'anonymous';
  state.sessionUser = null;
  state.appUsers = Object.values(PERSONAS).map((p) => ({ ...p }));
  state.calls = [];
  state.emails = [];
  state.storageCalls = [];
  state.authAdminCalls = [];
  state.fetchCalls = [];
  state.googleCalls = [];
  state.overrides = {};
}

export function setPersona(name: PersonaName): void {
  state.persona = name;
  if (name === 'anonymous') {
    state.sessionUser = null;
    return;
  }
  const p = PERSONAS[name];
  state.sessionUser = { id: `00000000-0000-4000-8000-0000000000${p.id}`, email: p.email, user_metadata: { name: p.name } };
}

/** Setzt eine Sitzung fuer eine Adresse ohne AppUser-Datensatz (neue Registrierung). */
export function setSessionEmail(email: string): void {
  state.persona = 'anonymous';
  state.sessionUser = { id: '00000000-0000-4000-8000-000000000099', email, user_metadata: {} };
}

export const WRITE_OPS = new Set(['create', 'createMany', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany']);

export function writes(): PrismaCall[] {
  return state.calls.filter((c) => WRITE_OPS.has(c.op) || (c.model === '$raw' && c.op === 'execute'));
}

export function callsOf(model: string, op?: string): PrismaCall[] {
  return state.calls.filter((c) => c.model === model && (!op || c.op === op));
}
