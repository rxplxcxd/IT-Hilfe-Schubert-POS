export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { encrypt } from '@/lib/crypto';
import { readJsonBody, requireApproved } from '@/lib/security/api-guard';

/**
 * Einstellungen.
 *
 * Sicherheit (A1/S-04):
 * - Nur freigegebene Nutzer (wartende/abgelehnte Konten: 403).
 * - Geheimnisse (Resend-API-Schluessel, Google-Client-Secret, Revolut-Schluessel)
 *   werden NIE an den Browser ausgegeben, auch nicht an Administratoren.
 *   Stattdessen nur "hinterlegt ja/nein" bzw. ein maskierter Platzhalter.
 * - Google-/Revolut-Konfiguration nur fuer Administratoren.
 * - Leere oder maskierte Werte ueberschreiben gespeicherte Geheimnisse nicht.
 */

const MASK = '••••••••';

async function loadGlobalSettings() {
  let settings = await prisma.settings.findUnique({ where: { id: 1 } });
  if (!settings) {
    settings = await prisma.settings.create({
      data: {
        id: 1,
        companyName: 'IT-Hilfe Schubert',
        ownerName: 'Leon Schubert',
        taxInfo: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
      },
    });
  }
  return settings;
}

export async function GET() {
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;
  const access = guard.access;
  const isAdmin = access.role === 'ADMIN';

  try {
    const settings: any = await loadGlobalSettings();

    // Fuer Mitarbeiter: Firmenname/E-Mail global (nur Anzeige, ausgegraut),
    // aber persoenliche Kontaktdaten aus dem AppUser-Datensatz.
    let ownerName = settings?.ownerName ?? '';
    let street = settings?.street ?? '';
    let zip = settings?.zip ?? '';
    let city = settings?.city ?? '';
    let phone = settings?.phone ?? '';

    if (!isAdmin) {
      const me: any = await prisma.appUser.findUnique({ where: { id: access.id } });
      ownerName = me?.name && me.name.trim() ? me.name : ownerName;
      street = me?.contactStreet ?? '';
      zip = me?.contactZip ?? '';
      city = me?.contactCity ?? '';
      phone = me?.contactPhone ?? '';
    }

    const common = {
      isAdmin,
      companyName: settings?.companyName ?? '',
      ownerName,
      street,
      zip,
      city,
      phone,
      email: settings?.email ?? '',
      taxInfo: settings?.taxInfo ?? '',
      invoiceHeader: settings?.invoiceHeader ?? '',
      logoUrl: settings?.logoPath ?? '',
      // Bankverbindung der Firma (steht auch auf jeder Rechnung; wird im Checkout gebraucht).
      bankName: settings?.bankName ?? '',
      iban: settings?.iban ?? '',
      bic: settings?.bic ?? '',
      mailDomain: settings?.mailDomain ?? 'ithilfeschubert.xyz',
      disclaimerDefaultText: settings?.disclaimerDefaultText ?? '',
      hqStreet: settings?.hqStreet ?? 'Alte Schulstr 4',
      hqZip: settings?.hqZip ?? '02694',
      hqCity: settings?.hqCity ?? 'Malschwitz',
    };

    if (!isAdmin) {
      return NextResponse.json(common, { headers: { 'Cache-Control': 'no-store' } });
    }

    const googleSecret = String(settings?.googleClientSecret ?? '').trim();
    const googleId = String(settings?.googleClientId ?? '').trim();
    const revolutKey = String(settings?.revolutSecretKey ?? '').trim();

    return NextResponse.json(
      {
        ...common,
        // Nur Status, nie der Wert.
        resendApiKeyConfigured: !!String(settings?.resendApiKey ?? '').trim(),
        googleClientId: googleId,
        googleClientSecret: googleSecret ? MASK : '',
        googleClientSecretHint: googleSecret
          ? `${googleSecret.length} Zeichen${googleSecret.startsWith('GOCSPX-') ? ' · beginnt mit GOCSPX-' : ' · beginnt NICHT mit GOCSPX-'}`
          : '',
        googleClientIdHint: googleId
          ? `${googleId.length} Zeichen${googleId.endsWith('.apps.googleusercontent.com') ? ' · endet auf .apps.googleusercontent.com' : ' · endet NICHT auf .apps.googleusercontent.com'}`
          : '',
        revolutMode: settings?.revolutMode ?? 'live',
        revolutConfigured: !!revolutKey,
        revolutSecretKey: revolutKey ? MASK : '',
        revolutSecretKeyHint: revolutKey ? `hinterlegt${revolutKey.startsWith('enc::') ? ' · verschlüsselt gespeichert' : ''}` : '',
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error: any) {
    console.error('Settings GET error:', error?.message);
    return NextResponse.json(null, { status: 500 });
  }
}

/** String-Feld uebernehmen: nur echte Strings, sonst undefined (wie "nicht angegeben"). */
function str(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.slice(0, maxLen);
}

/** Feldlaengen vorab pruefen, damit zu lange Eingaben abgelehnt statt still gekuerzt werden. */
const FIELD_LIMITS: Record<string, number> = {
  companyName: 200, ownerName: 200, street: 200, zip: 20, city: 200, phone: 50, email: 254,
  taxInfo: 2000, invoiceHeader: 5000, logoUrl: 2048, bankName: 200, iban: 50, bic: 20,
  googleClientId: 300, disclaimerDefaultText: 5000, hqStreet: 200, hqZip: 20, hqCity: 200,
  mailDomain: 253, revolutMode: 20,
};

function tooLongField(data: Record<string, any>): string | null {
  for (const [key, max] of Object.entries(FIELD_LIMITS)) {
    if (typeof data[key] === 'string' && data[key].length > max) return key;
  }
  return null;
}

/** Neues Geheimnis nur, wenn wirklich ein neuer Wert eingegeben wurde. */
function newSecret(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const v = value.trim();
  if (!v || v.includes('•') || v.length > 500) return undefined;
  return v;
}

function safeLogo(value: unknown): string | undefined {
  const v = str(value, 2048);
  if (v === undefined) return undefined;
  return /^\s*(javascript|data|vbscript):/i.test(v) ? undefined : v;
}

export async function PUT(request: Request) {
  const guard = await requireApproved();
  if (!guard.ok) return guard.response;
  const access = guard.access;
  const isAdmin = access.role === 'ADMIN';

  const data = await readJsonBody(request, 64 * 1024);
  if (!data) return NextResponse.json({ error: 'Ungültige Anfrage' }, { status: 400 });
  const longField = tooLongField(data);
  if (longField) return NextResponse.json({ error: `Eingabe zu lang: ${longField}` }, { status: 400 });

  try {
    // Mitarbeiter duerfen NUR ihre eigenen Kontaktdaten aendern.
    if (!isAdmin) {
      const fields = {
        name: str(data.ownerName, 200),
        contactStreet: str(data.street, 200),
        contactZip: str(data.zip, 20),
        contactCity: str(data.city, 200),
        contactPhone: str(data.phone, 50),
      };
      await prisma.appUser.update({
        where: { id: access.id },
        data: {
          name: fields.name ?? access.name,
          contactStreet: fields.contactStreet ?? '',
          contactZip: fields.contactZip ?? '',
          contactCity: fields.contactCity ?? '',
          contactPhone: fields.contactPhone ?? '',
        } as any,
      });
      return NextResponse.json({ success: true });
    }

    // Google-Zugangsdaten von Copy-Paste-Muell (Leerzeichen, Zeilenumbrueche,
    // Anfuehrungszeichen) befreien - sonst lehnt Google mit "invalid_client" ab.
    const cleanCred = (v: string) => v.replace(/[\s]+/g, '').replace(/^["'„“”<]+/, '').replace(/["'„“”>]+$/, '');

    const googleClientId = str(data.googleClientId, 300);
    const googleClientSecret = newSecret(data.googleClientSecret);
    const revolutSecretKey = newSecret(data.revolutSecretKey);
    const resendApiKey = newSecret(data.resendApiKey);

    const shared = {
      companyName: str(data.companyName, 200),
      ownerName: str(data.ownerName, 200),
      street: str(data.street, 200),
      zip: str(data.zip, 20),
      city: str(data.city, 200),
      phone: str(data.phone, 50),
      email: str(data.email, 254),
      taxInfo: str(data.taxInfo, 2000),
      invoiceHeader: str(data.invoiceHeader, 5000),
      logoPath: safeLogo(data.logoUrl),
      bankName: str(data.bankName, 200),
      iban: str(data.iban, 50),
      bic: str(data.bic, 20),
    };

    // Admin aendert die globalen Firmen-Einstellungen.
    await prisma.settings.upsert({
      where: { id: 1 },
      update: {
        companyName: shared.companyName ?? 'IT-Hilfe Schubert',
        ownerName: shared.ownerName ?? 'Leon Schubert',
        street: shared.street ?? '',
        zip: shared.zip ?? '',
        city: shared.city ?? '',
        phone: shared.phone ?? '',
        email: shared.email ?? '',
        taxInfo: shared.taxInfo ?? 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
        invoiceHeader: shared.invoiceHeader ?? '',
        logoPath: shared.logoPath ?? '',
        bankName: shared.bankName ?? '',
        iban: shared.iban ?? '',
        bic: shared.bic ?? '',
        // Geheimnisse nur bei echter Neueingabe aendern (nie leeren).
        ...(resendApiKey ? { resendApiKey } : {}),
        ...(googleClientId !== undefined ? { googleClientId: cleanCred(googleClientId) } : {}),
        ...(googleClientSecret ? { googleClientSecret: cleanCred(googleClientSecret) } : {}),
        ...(str(data.disclaimerDefaultText, 5000) !== undefined ? { disclaimerDefaultText: data.disclaimerDefaultText } : {}),
        ...(str(data.hqStreet, 200) !== undefined ? { hqStreet: data.hqStreet } : {}),
        ...(str(data.hqZip, 20) !== undefined ? { hqZip: data.hqZip } : {}),
        ...(str(data.hqCity, 200) !== undefined ? { hqCity: data.hqCity } : {}),
        ...(str(data.mailDomain, 253) !== undefined ? { mailDomain: data.mailDomain } : {}),
        ...(revolutSecretKey ? { revolutSecretKey: encrypt(cleanCred(revolutSecretKey)) } : {}),
        ...(str(data.revolutMode, 20) !== undefined ? { revolutMode: data.revolutMode } : {}),
      },
      create: {
        id: 1,
        companyName: shared.companyName ?? 'IT-Hilfe Schubert',
        ownerName: shared.ownerName ?? 'Leon Schubert',
        street: shared.street ?? '',
        zip: shared.zip ?? '',
        city: shared.city ?? '',
        phone: shared.phone ?? '',
        email: shared.email ?? '',
        taxInfo: shared.taxInfo ?? 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
        invoiceHeader: shared.invoiceHeader ?? '',
        logoPath: shared.logoPath ?? '',
        resendApiKey: resendApiKey ?? '',
        bankName: shared.bankName ?? '',
        iban: shared.iban ?? '',
        bic: shared.bic ?? '',
        googleClientId: googleClientId !== undefined ? cleanCred(googleClientId) : '',
        googleClientSecret: googleClientSecret ? cleanCred(googleClientSecret) : '',
        disclaimerDefaultText: str(data.disclaimerDefaultText, 5000) ?? '',
        hqStreet: str(data.hqStreet, 200) ?? 'Alte Schulstr 4',
        hqZip: str(data.hqZip, 20) ?? '02694',
        hqCity: str(data.hqCity, 200) ?? 'Malschwitz',
        mailDomain: str(data.mailDomain, 253) ?? 'ithilfeschubert.xyz',
        revolutSecretKey: revolutSecretKey ? encrypt(cleanCred(revolutSecretKey)) : '',
        revolutMode: str(data.revolutMode, 20) ?? 'live',
      } as any,
    });

    // Update env vars for Gmail API if credentials provided (wie bisher)
    if (googleClientId) process.env.GOOGLE_GMAIL_CLIENT_ID = cleanCred(googleClientId);
    const updatedSettings = await prisma.settings.findUnique({ where: { id: 1 } });
    if (updatedSettings?.googleClientSecret) process.env.GOOGLE_GMAIL_CLIENT_SECRET = updatedSettings.googleClientSecret;

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Settings PUT error:', error?.message);
    return NextResponse.json({ error: 'Fehler' }, { status: 500 });
  }
}
