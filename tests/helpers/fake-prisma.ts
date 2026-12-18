import { state } from './state';

/**
 * Minimaler Prisma-Ersatz fuer Tests.
 *
 * - Jeder Aufruf wird protokolliert (state.calls), Schreibzugriffe sind so pruefbar.
 * - Lesezugriffe liefern "Sentinel"-Datensaetze, deren Texte SENTINEL enthalten.
 *   Taucht SENTINEL in einer Antwort an einen unberechtigten Nutzer auf, wurden
 *   Daten offengelegt.
 * - Der in lib/access.ts genutzte "unmoegliche Filter" ({ id: -1 }) liefert leere
 *   Ergebnisse wie die echte Datenbank.
 * - Einzelne Tests koennen Antworten per state.overrides['model.op'] festlegen.
 */

export const SENTINEL = 'SENTINEL_LEAK_7f3a';
export const FOREIGN_OWNER_ID = 999;

export function containsImpossibleFilter(where: unknown, depth = 0): boolean {
  if (!where || typeof where !== 'object' || depth > 6) return false;
  for (const [key, value] of Object.entries(where as Record<string, unknown>)) {
    if ((key === 'id' || key === 'ownerId') && value === -1) return true;
    if (value && typeof value === 'object' && containsImpossibleFilter(value, depth + 1)) return true;
  }
  return false;
}

const OWNER_KEYS = new Set(['ownerId', 'createdById', 'userId', 'authorId']);

/**
 * true, wenn der Filter einen anderen Besitzer als FOREIGN_OWNER_ID verlangt
 * (z. B. { ownerId: 14 } oder { customer: { ownerId: 14 } }). Die Sentinel-
 * Datensaetze gehoeren FOREIGN_OWNER_ID und passen dann - wie in der echten
 * Datenbank - nicht zum Filter.
 */
export function requiresOtherOwner(where: unknown, depth = 0): boolean {
  if (!where || typeof where !== 'object' || depth > 6) return false;
  for (const [key, value] of Object.entries(where as Record<string, unknown>)) {
    if (OWNER_KEYS.has(key)) {
      const v = value && typeof value === 'object' && 'equals' in (value as any) ? (value as any).equals : value;
      if (typeof v === 'number' && v !== FOREIGN_OWNER_ID) return true;
    }
    if (value && typeof value === 'object' && requiresOtherOwner(value, depth + 1)) return true;
  }
  return false;
}

function noMatch(where: unknown): boolean {
  return containsImpossibleFilter(where) || requiresOtherOwner(where);
}

function sentinelRow(model: string): Record<string, any> {
  const base = {
    id: 4242,
    createdAt: new Date('2026-01-05T10:00:00Z'),
    updatedAt: new Date('2026-01-05T10:00:00Z'),
  };
  switch (model) {
    case 'settings':
      return {
        ...base,
        id: 1,
        companyName: 'Testfirma',
        ownerName: 'Test Inhaber',
        street: '',
        zip: '',
        city: '',
        phone: '',
        email: 'inhaber@example.test',
        taxInfo: 'Testhinweis Steuer',
        invoiceHeader: '',
        logoPath: '',
        logoIsPublic: true,
        resendApiKey: `${SENTINEL}_resend_secret`,
        bankName: 'Testbank',
        iban: 'DE00000000000000000000',
        bic: 'TESTDEFFXXX',
        googleClientId: 'test-client-id.apps.googleusercontent.com',
        googleClientSecret: `${SENTINEL}_google_secret`,
        revolutSecretKey: `${SENTINEL}_revolut_secret`,
        revolutMode: 'sandbox',
        mailDomain: 'example.test',
        disclaimerDefaultText: 'Test',
        hqStreet: '',
        hqZip: '',
        hqCity: '',
        nextCaseNumber: 1,
        nextStornoNumber: 1,
        nextTicketNumber: 1,
      };
    case 'appUser':
      return {
        ...base,
        id: FOREIGN_OWNER_ID,
        email: 'fremd@example.test',
        name: SENTINEL,
        role: 'EMPLOYEE',
        status: 'APPROVED',
        employeeNo: 99,
        iban: SENTINEL,
        socialSecurityNo: SENTINEL,
        taxId: SENTINEL,
        inviteToken: null,
      };
    case 'gmailToken':
      return null as any;
    default:
      return {
        ...base,
        ownerId: FOREIGN_OWNER_ID,
        customerId: 4242,
        workLogId: 4242,
        orderId: 4242,
        ticketId: 4242,
        createdById: FOREIGN_OWNER_ID,
        name: SENTINEL,
        firstName: SENTINEL,
        lastName: SENTINEL,
        email: 'sentinel@example.test',
        phone: SENTINEL,
        address: SENTINEL,
        notes: SENTINEL,
        title: SENTINEL,
        subject: SENTINEL,
        description: SENTINEL,
        body: SENTINEL,
        password: SENTINEL,
        wifiPassword: SENTINEL,
        status: 'OFFEN',
        quoteNumber: 'AN-TEST-0001',
        invoiceNumber: 'RE-TEST-0001',
        orderNumber: 'AU-TEST-0001',
        caseNumber: 'V-TEST-0001',
        ticketNumber: 'T-TEST-0001',
        total: 10,
        subtotal: 10,
        discount: 0,
        travelCost: 0,
        amount: 10,
        quantity: 1,
        unitPrice: 10,
        validUntil: null,
        convertedInvoiceId: null,
        acceptedAt: null,
        filePath: 'public/uploads/1700000000000-test.jpg',
        fileUrl: 'https://test-project.supabase.co/storage/v1/object/public/uploads/public/uploads/1700000000000-test.jpg',
        items: [],
        photos: [],
        attachments: [],
        messages: [],
        customer: { id: 4242, ownerId: FOREIGN_OWNER_ID, firstName: SENTINEL, lastName: SENTINEL, email: 'sentinel@example.test' },
      };
  }
}

const zeroProxy = new Proxy({}, { get: (_t, key) => (key === 'then' ? undefined : 0) });
const nullProxy = new Proxy({}, { get: (_t, key) => (key === 'then' ? undefined : null) });

function appUserDefault(op: string, args: any): any {
  const where = args?.where ?? {};
  const users = state.appUsers;
  switch (op) {
    case 'findUnique':
    case 'findUniqueOrThrow':
    case 'findFirst':
    case 'findFirstOrThrow': {
      if (containsImpossibleFilter(where)) return null;
      if (typeof where.email === 'string') return users.find((u) => u.email === where.email.toLowerCase()) ?? null;
      if (typeof where.id === 'number') return users.find((u) => u.id === where.id) ?? (where.id === FOREIGN_OWNER_ID ? sentinelRow('appUser') : null);
      if (typeof where.inviteToken === 'string') {
        return users.find((u) => u.inviteToken === where.inviteToken && (!where.status || u.status === where.status)) ?? null;
      }
      if (typeof where.employeeNo === 'number') return users.find((u) => u.employeeNo === where.employeeNo) ?? null;
      return sentinelRow('appUser');
    }
    case 'findMany':
      return containsImpossibleFilter(where) ? [] : [sentinelRow('appUser')];
    case 'count':
      return users.length;
    case 'aggregate':
      return { _max: { employeeNo: 20 }, _min: nullProxy, _sum: zeroProxy, _avg: zeroProxy, _count: zeroProxy };
    default:
      return undefined;
  }
}

function defaultResult(model: string, op: string, args: any): any {
  if (model === 'appUser') {
    const r = appUserDefault(op, args);
    if (r !== undefined) return r;
  }
  const where = args?.where;
  switch (op) {
    case 'findMany':
      return noMatch(where) ? [] : [sentinelRow(model)].filter(Boolean);
    case 'findUnique':
    case 'findFirst':
    case 'findUniqueOrThrow':
    case 'findFirstOrThrow':
      return noMatch(where) ? null : sentinelRow(model);
    case 'count':
      return 0;
    case 'aggregate':
      return { _sum: zeroProxy, _max: nullProxy, _min: nullProxy, _avg: zeroProxy, _count: zeroProxy };
    case 'groupBy':
      return [];
    case 'create':
    case 'update':
    case 'upsert':
      return { ...(sentinelRow(model) || {}), ...(args?.data ?? args?.create ?? {}), id: 4243 };
    case 'delete':
      return sentinelRow(model);
    case 'createMany':
      return { count: 1 };
    case 'updateMany':
    case 'deleteMany':
      return { count: noMatch(where) ? 0 : 1 };
    default:
      return null;
  }
}

function modelProxy(model: string) {
  return new Proxy(
    {},
    {
      get(_target, op: string | symbol) {
        if (typeof op !== 'string' || op === 'then') return undefined;
        return async (args: any) => {
          state.calls.push({ model, op, args });
          const override = state.overrides[`${model}.${op}`];
          if (override) return override(args);
          return defaultResult(model, op, args);
        };
      },
    },
  );
}

export const fakePrisma: any = new Proxy(
  {},
  {
    get(_target, prop: string | symbol) {
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      if (prop === '$transaction') {
        return async (arg: any) => (Array.isArray(arg) ? Promise.all(arg) : arg(fakePrisma));
      }
      if (prop === '$queryRaw' || prop === '$queryRawUnsafe') {
        return async () => {
          state.calls.push({ model: '$raw', op: 'query', args: null });
          return [];
        };
      }
      if (prop === '$executeRaw' || prop === '$executeRawUnsafe') {
        return async () => {
          state.calls.push({ model: '$raw', op: 'execute', args: null });
          return 0;
        };
      }
      if (prop.startsWith('$')) return async () => undefined;
      return modelProxy(prop);
    },
  },
);
