/**
 * Zentrale, schoen gestaltete HTML-E-Mail-Vorlagen (Resend).
 * Blau-Theme passend zur App (#1e40af).
 *
 * Sicherheit: Alle Werte aus Formularen, Datenbank oder Einstellungen werden
 * mit escapeHtml() eingesetzt, damit keine fremden HTML-Tags oder Links in
 * die Mails gelangen (HTML-Injection / Phishing ueber unsere Absenderdomain).
 */

import { escapeHtml } from '@/lib/security/html';

const BRAND = '#1e40af';
const BRAND_DARK = '#1e3a8a';
const BG = '#f1f5f9';

function layout(title: string, inner: string, footer: string) {
  return `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background:${BG};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:560px;margin:0 auto;padding:24px 16px;">
    <div style="background:linear-gradient(135deg,${BRAND},${BRAND_DARK});border-radius:18px 18px 0 0;padding:32px 28px;text-align:center;">
      <div style="font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#bfdbfe;font-weight:600;">IT-Hilfe Schubert</div>
      <h1 style="margin:8px 0 0;color:#ffffff;font-size:24px;font-weight:700;">${title}</h1>
    </div>
    <div style="background:#ffffff;padding:32px 28px;border-radius:0 0 18px 18px;box-shadow:0 10px 25px rgba(15,23,42,0.06);">
      ${inner}
    </div>
    <div style="text-align:center;color:#94a3b8;font-size:12px;padding:20px 8px;line-height:1.6;">
      ${footer}
    </div>
  </div>
</body></html>`;
}

/** Tabellenzeile mit Text-Wert (wird escaped). */
function infoRow(label: string, value: string | null | undefined) {
  if (!value) return '';
  return infoRowHtml(label, escapeHtml(value));
}

/** Tabellenzeile mit bereits sicherem HTML (nur fuer intern gebaute Fragmente). */
function infoRowHtml(label: string, safeHtml: string) {
  if (!safeHtml) return '';
  return `<tr>
    <td style="padding:10px 0;border-bottom:1px solid #f1f5f9;color:#64748b;font-size:14px;width:38%;vertical-align:top;">${escapeHtml(label)}</td>
    <td style="padding:10px 0;border-bottom:1px solid #f1f5f9;color:#0f172a;font-size:14px;font-weight:600;">${safeHtml}</td>
  </tr>`;
}

function formatDate(date: string | Date) {
  const d = new Date(date);
  return d.toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', timeZone: 'Europe/Berlin' });
}

export interface AppointmentEmailData {
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  address?: string;
  description?: string;
  date: string | Date;
  startTime: string;
  endTime: string;
  companyName?: string;
  ownerName?: string;
  phone?: string;
}

/**
 * Bestaetigung an den Kunden.
 * Bewusst ohne Adresse und Anliegen: Die Empfaengeradresse stammt aus einem
 * oeffentlichen Formular. Freitexte Dritter sollen nicht ueber unsere
 * Absenderdomain an beliebige Adressen verschickt werden koennen.
 */
export function appointmentCustomerHtml(d: AppointmentEmailData) {
  const company = escapeHtml(d.companyName || 'IT-Hilfe Schubert');
  const inner = `
    <p style="margin:0 0 16px;font-size:16px;line-height:1.6;">Hallo <strong>${escapeHtml(d.customerName)}</strong>,</p>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#334155;">vielen Dank fuer Ihre Terminanfrage! Wir haben Ihren Wunschtermin erhalten und melden uns in Kuerze zur Bestaetigung bei Ihnen.</p>
    <div style="background:#eff6ff;border:1px solid #dbeafe;border-radius:14px;padding:20px 22px;margin:0 0 20px;">
      <div style="font-size:13px;color:${BRAND};font-weight:700;text-transform:uppercase;letter-spacing:1px;margin-bottom:12px;">Ihr Termin</div>
      <table style="width:100%;border-collapse:collapse;">
        ${infoRow('Datum', formatDate(d.date))}
        ${infoRow('Uhrzeit', `${d.startTime} - ${d.endTime} Uhr`)}
      </table>
    </div>
    <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:#334155;">Falls Sie Fragen haben oder den Termin aendern moechten, erreichen Sie uns${d.phone ? ` telefonisch unter <strong>${escapeHtml(d.phone)}</strong>` : ''}.</p>
    <p style="margin:20px 0 0;font-size:15px;line-height:1.6;">Herzliche Gruesse<br><strong>${escapeHtml(d.ownerName || 'Leon Schubert')}</strong><br>${company}</p>`;
  return layout('Terminanfrage erhalten', inner, `Diese E-Mail wurde automatisch von ${company} gesendet.`);
}

/** Benachrichtigung an den Admin/Inhaber */
export function appointmentAdminHtml(d: AppointmentEmailData) {
  const inner = `
    <p style="margin:0 0 16px;font-size:16px;line-height:1.6;"><strong>Neue Terminbuchung eingegangen!</strong></p>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:20px 22px;margin:0 0 12px;">
      <div style="font-size:13px;color:${BRAND};font-weight:700;text-transform:uppercase;letter-spacing:1px;margin-bottom:12px;">Termindetails</div>
      <table style="width:100%;border-collapse:collapse;">
        ${infoRow('Datum', formatDate(d.date))}
        ${infoRow('Uhrzeit', `${d.startTime} - ${d.endTime} Uhr`)}
      </table>
    </div>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:20px 22px;">
      <div style="font-size:13px;color:${BRAND};font-weight:700;text-transform:uppercase;letter-spacing:1px;margin-bottom:12px;">Kunde</div>
      <table style="width:100%;border-collapse:collapse;">
        ${infoRow('Name', d.customerName)}
        ${infoRow('Telefon', d.customerPhone)}
        ${infoRow('E-Mail', d.customerEmail || '')}
        ${infoRow('Adresse', d.address || '')}
        ${infoRow('Anliegen', d.description || '')}
      </table>
    </div>`;
  return layout('Neue Terminbuchung', inner, 'Automatische Benachrichtigung aus Ihrem POS-System.');
}

export interface AdminUserEmailData {
  name: string;
  email: string;
}

/** Info an Inhaber: neuer Admin-User registriert */
export function newAdminUserHtml(d: AdminUserEmailData) {
  const inner = `
    <p style="margin:0 0 16px;font-size:16px;line-height:1.6;"><strong>Ein neuer Benutzer hat sich registriert.</strong></p>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:20px 22px;">
      <table style="width:100%;border-collapse:collapse;">
        ${infoRow('Name', d.name)}
        ${infoRow('E-Mail', d.email)}
      </table>
    </div>
    <p style="margin:20px 0 0;font-size:14px;line-height:1.6;color:#334155;">Bitte pruefen Sie, ob dieser Zugriff berechtigt ist.</p>`;
  return layout('Neuer Benutzer', inner, 'Automatische Benachrichtigung aus Ihrem POS-System.');
}

/** Info an den Mitarbeiter: Zugang wurde freigeschaltet */
export function accessApprovedHtml(d: { name?: string }) {
  const inner = `
    <p style="margin:0 0 16px;font-size:16px;line-height:1.6;">Hallo <strong>${escapeHtml(d.name || '')}</strong>,</p>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#334155;">gute Nachrichten! Dein Zugang zum Kassensystem von <strong>IT-Hilfe Schubert</strong> wurde soeben vom Administrator freigeschaltet.</p>
    <div style="background:#ecfdf5;border:1px solid #d1fae5;border-radius:14px;padding:20px 22px;margin:0 0 20px;">
      <div style="font-size:13px;color:#059669;font-weight:700;text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;">Zugang aktiv</div>
      <p style="margin:0;font-size:15px;line-height:1.6;color:#065f46;">Du kannst dich ab sofort mit deiner E-Mail-Adresse und deinem Passwort anmelden.</p>
    </div>
    <p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">Viel Erfolg und gutes Gelingen!</p>`;
  return layout('Zugang freigeschaltet', inner, 'Automatische Benachrichtigung aus dem POS-System von IT-Hilfe Schubert.');
}

export interface NewTicketEmailData {
  ticketNumber: string;
  subject: string;
  employeeName: string;
  priority: string;
  description: string;
}

/** Info an den Admin: neues Support-Ticket eines Mitarbeiters */
export function newTicketAdminHtml(d: NewTicketEmailData) {
  const prioColor = d.priority === 'HOCH' ? '#dc2626' : d.priority === 'NIEDRIG' ? '#64748b' : '#2563eb';
  const inner = `
    <p style="margin:0 0 16px;font-size:16px;line-height:1.6;"><strong>${escapeHtml(d.employeeName || 'Ein Mitarbeiter')}</strong> hat ein neues Support-Ticket erstellt.</p>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:20px 22px;">
      <table style="width:100%;border-collapse:collapse;">
        ${infoRow('Ticket-Nr.', d.ticketNumber)}
        ${infoRow('Betreff', d.subject)}
        ${infoRow('Mitarbeiter', d.employeeName)}
        ${infoRowHtml('Priorität', d.priority ? `<span style="color:${prioColor};font-weight:700;">${escapeHtml(d.priority)}</span>` : '')}
      </table>
    </div>
    ${d.description ? `<div style="margin:18px 0 0;padding:16px 18px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;font-size:14px;line-height:1.6;color:#334155;white-space:pre-wrap;">${escapeHtml(d.description)}</div>` : ''}
    <p style="margin:20px 0 0;font-size:14px;line-height:1.6;color:#334155;">Bitte im Ticketsystem bearbeiten.</p>`;
  return layout('Neues Ticket', inner, 'Automatische Benachrichtigung aus dem POS-System von IT-Hilfe Schubert.');
}

export interface TicketReplyEmailData {
  ticketNumber: string;
  subject: string;
  authorName: string;
  body: string;
}

/** Info an die Gegenseite: neue Antwort in einem Ticket */
export function ticketReplyHtml(d: TicketReplyEmailData) {
  const inner = `
    <p style="margin:0 0 16px;font-size:16px;line-height:1.6;">Neue Antwort im Ticket <strong>${escapeHtml(d.ticketNumber)}</strong>.</p>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:20px 22px;">
      <table style="width:100%;border-collapse:collapse;">
        ${infoRow('Betreff', d.subject)}
        ${infoRow('Von', d.authorName)}
      </table>
    </div>
    <div style="margin:18px 0 0;padding:16px 18px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;font-size:14px;line-height:1.6;color:#334155;white-space:pre-wrap;">${escapeHtml(d.body)}</div>`;
  return layout('Neue Antwort', inner, 'Automatische Benachrichtigung aus dem POS-System von IT-Hilfe Schubert.');
}

export interface TicketDeadlineReminderData {
  ticketNumber: string;
  subject: string;
  employeeName?: string;
  dueDate: string | Date;
  /** 'soon3' | 'soon1' | 'hour1' | 'overdue' */
  stage: 'soon3' | 'soon1' | 'hour1' | 'overdue';
}

/** Erinnerung an eine gesetzte Ticket-Frist */
export function ticketDeadlineReminderHtml(d: TicketDeadlineReminderData) {
  const due = new Date(d.dueDate);
  const dueStr = due.toLocaleString('de-DE', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });

  const stageMap: Record<string, { headline: string; intro: string; accent: string; badge: string }> = {
    soon3: {
      headline: 'Noch 3 Tage bis zur Frist',
      intro: 'ein kleiner Hinweis vorab: Für dieses Ticket läuft in drei Tagen die gesetzte Frist ab. Genug Zeit, um es in Ruhe abzuschließen.',
      accent: '#2563eb',
      badge: 'Noch 3 Tage',
    },
    soon1: {
      headline: 'Noch 1 Tag bis zur Frist',
      intro: 'morgen ist es soweit: Die Frist für dieses Ticket läuft in einem Tag ab. Am besten heute noch einen Blick darauf werfen.',
      accent: '#d97706',
      badge: 'Noch 1 Tag',
    },
    hour1: {
      headline: 'Nur noch etwa 1 Stunde',
      intro: 'jetzt wird es knapp: Die Frist für dieses Ticket läuft in ungefähr einer Stunde ab. Bitte kümmere dich zeitnah darum.',
      accent: '#dc2626',
      badge: 'Noch 1 Stunde',
    },
    overdue: {
      headline: 'Frist überschritten',
      intro: 'die gesetzte Frist für dieses Ticket ist inzwischen abgelaufen. Bitte schau es dir so schnell wie möglich an und schließe es ab.',
      accent: '#b91c1c',
      badge: 'Überfällig',
    },
  };
  const s = stageMap[d.stage] || stageMap.soon3;

  const inner = `
    <p style="margin:0 0 16px;font-size:16px;line-height:1.6;">Hallo${d.employeeName ? ' ' + escapeHtml(d.employeeName) : ''},</p>
    <p style="margin:0 0 18px;font-size:15px;line-height:1.7;color:#334155;">${s.intro}</p>
    <div style="text-align:center;margin:0 0 20px;">
      <span style="display:inline-block;background:${s.accent};color:#ffffff;font-weight:700;font-size:13px;letter-spacing:0.5px;padding:8px 16px;border-radius:999px;">${s.badge}</span>
    </div>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:20px 22px;">
      <table style="width:100%;border-collapse:collapse;">
        ${infoRow('Ticket', d.ticketNumber)}
        ${infoRow('Betreff', d.subject)}
        ${infoRow('Frist', dueStr)}
      </table>
    </div>
    <p style="margin:20px 0 0;font-size:14px;line-height:1.6;color:#334155;">Du findest das Ticket direkt im Ticketsystem der App.</p>`;
  return layout(s.headline, inner, 'Automatische Frist-Erinnerung aus dem POS-System von IT-Hilfe Schubert.');
}

// ---- Phase B: Einladung & Willkommen (Punkte 10, 14) ----

export interface InviteEmailData {
  name: string;
  inviteUrl: string;
}

export function inviteEmployeeHtml(d: InviteEmailData) {
  const inviteUrl = escapeHtml(d.inviteUrl);
  const inner = `
    <p style="margin:0 0 16px;font-size:16px;line-height:1.6;">Hallo ${escapeHtml(d.name)},</p>
    <p style="margin:0 0 18px;font-size:15px;line-height:1.7;color:#334155;">
      Du wurdest als neues Teammitglied bei <strong>IT-Hilfe Schubert</strong> eingeladen.
      Klicke auf den Button, um dein Passwort festzulegen und sofort loszulegen:
    </p>
    <div style="text-align:center;margin:24px 0;">
      <a href="${inviteUrl}" style="display:inline-block;background:#1e40af;color:#ffffff;font-weight:700;font-size:15px;padding:12px 32px;border-radius:10px;text-decoration:none;">
        Einladung annehmen
      </a>
    </div>
    <p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#64748b;">
      Der Link ist 7 Tage gültig. Falls er nicht funktioniert, kopiere diese Adresse in deinen Browser:
    </p>
    <p style="margin:0 0 0;font-size:12px;word-break:break-all;color:#94a3b8;">${inviteUrl}</p>`;
  return layout('Einladung: IT-Hilfe Schubert', inner, 'Diese Einladung wurde automatisch von IT-Hilfe Schubert versendet.');
}

export interface WelcomeEmailData {
  name: string;
  employeeNo?: number | null;
  firmEmail?: string;
}

export function welcomeEmployeeHtml(d: WelcomeEmailData) {
  const empCode = d.employeeNo ? `M${String(d.employeeNo).padStart(3, '0')}` : '';
  const inner = `
    <p style="margin:0 0 16px;font-size:16px;line-height:1.6;">Hallo ${escapeHtml(d.name)},</p>
    <p style="margin:0 0 18px;font-size:15px;line-height:1.7;color:#334155;">
      herzlich willkommen im Team! Dein Zugang ist jetzt aktiv. Hier sind deine Eckdaten:
    </p>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:20px 22px;">
      <table style="width:100%;border-collapse:collapse;">
        ${empCode ? infoRow('Mitarbeiter-Nr.', empCode) : ''}
        ${d.firmEmail ? infoRow('Firmen-E-Mail', d.firmEmail) : ''}
      </table>
    </div>
    <p style="margin:20px 0 6px;font-size:15px;line-height:1.7;color:#334155;font-weight:600;">So geht es weiter:</p>
    <ol style="margin:0 0 20px;padding-left:20px;font-size:14px;line-height:1.8;color:#334155;">
      <li>Melde dich mit deiner E-Mail und deinem Passwort an.</li>
      <li>Vervollständige dein Profil im Onboarding-Assistenten.</li>
      <li>Verbinde dein Gmail-Postfach, damit du E-Mails direkt aus der App senden kannst.</li>
    </ol>
    <p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">Bei Fragen wende dich einfach an deinen Administrator. Viel Erfolg!</p>`;
  return layout('Willkommen bei IT-Hilfe Schubert!', inner, 'Automatische Willkommens-E-Mail von IT-Hilfe Schubert.');
}

// ============================================================================
//  Ausgehende Mitarbeiter-E-Mails (Gmail-Tab) — gebrandeter Header + Footer
// ============================================================================

export interface OutgoingEmailSender {
  senderName?: string;   // voller Name des Mitarbeiters (z.B. "Leon Schubert")
  position?: string;     // Funktion/Rolle (z.B. "Inhaber", "Techniker")
  phone?: string;        // Telefon (persoenlich oder Firma)
  email?: string;        // Firmen-E-Mail (z.B. admin@ithilfeschubert.xyz)
  companyName?: string;  // Firmenname
  street?: string;       // Firmen-/Kontaktadresse
  zip?: string;
  city?: string;
  website?: string;      // z.B. www.ithilfeschubert.xyz
}

/**
 * Prueft grob, ob der Text bereits HTML enthaelt. Falls nicht (reiner Text
 * aus dem Textfeld), werden Zeilenumbrueche in <br> gewandelt.
 */
function normalizeBody(body: string): string {
  const b = body || '';
  const looksLikeHtml = /<\/?[a-z][\s\S]*>/i.test(b);
  if (looksLikeHtml) return b;
  const esc = b
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return esc.replace(/\r\n|\r|\n/g, '<br>');
}

/**
 * Umschliesst den vom Mitarbeiter verfassten Text mit einem gebrandeten
 * Header und einem aus den Kontaktdaten erzeugten Signatur-Footer.
 * Farb- und Stilcharakter passend zur App (Blau-Theme #1e40af).
 */
export function outgoingEmailHtml(bodyText: string, s: OutgoingEmailSender): string {
  const company = escapeHtml(s.companyName || 'IT-Hilfe Schubert');
  const name = escapeHtml(s.senderName || 'Leon Schubert');
  // Der Text stammt vom angemeldeten Mitarbeiter selbst (eigene ausgehende Mail).
  const inner = normalizeBody(bodyText);

  const addressParts = escapeHtml([s.street, [s.zip, s.city].filter(Boolean).join(' ')].filter(Boolean).join(', '));
  const contactLines: string[] = [];
  if (s.position) contactLines.push(`<span style="color:#64748b;">${escapeHtml(s.position)}</span>`);
  if (s.phone) {
    const tel = s.phone.replace(/[^0-9+]/g, '');
    contactLines.push(
      tel
        ? `Tel: <a href="tel:${escapeHtml(tel)}" style="color:${BRAND};text-decoration:none;">${escapeHtml(s.phone)}</a>`
        : `Tel: ${escapeHtml(s.phone)}`,
    );
  }
  if (s.email) {
    const mail = /^[^\s@<>"']+@[^\s@<>"']+$/.test(s.email.trim()) ? s.email.trim() : '';
    contactLines.push(
      mail
        ? `<a href="mailto:${escapeHtml(mail)}" style="color:${BRAND};text-decoration:none;">${escapeHtml(mail)}</a>`
        : escapeHtml(s.email),
    );
  }
  if (s.website) {
    const host = s.website.trim().replace(/^https?:\/\//i, '');
    const valid = /^[A-Za-z0-9.-]+(\/[A-Za-z0-9._~\/-]*)?$/.test(host);
    contactLines.push(
      valid
        ? `<a href="https://${escapeHtml(host)}" style="color:${BRAND};text-decoration:none;">${escapeHtml(s.website)}</a>`
        : escapeHtml(s.website),
    );
  }

  const signature = `
    <table style="width:100%;border-collapse:collapse;margin:0;">
      <tr>
        <td style="width:4px;background:${BRAND};border-radius:2px;"></td>
        <td style="padding-left:16px;">
          <div style="font-size:16px;font-weight:700;color:#0f172a;">${name}</div>
          <div style="font-size:13px;color:${BRAND};font-weight:600;margin:2px 0 8px;">${company}</div>
          <div style="font-size:13px;color:#475569;line-height:1.7;">${contactLines.join('<br>')}</div>
          ${addressParts ? `<div style="font-size:12px;color:#94a3b8;margin-top:8px;">${addressParts}</div>` : ''}
        </td>
      </tr>
    </table>`;

  return `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background:${BG};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:600px;margin:0 auto;padding:24px 16px;">
    <div style="background:linear-gradient(135deg,${BRAND},${BRAND_DARK});border-radius:16px 16px 0 0;padding:22px 28px;">
      <div style="font-size:18px;font-weight:700;color:#ffffff;letter-spacing:0.3px;">${company}</div>
      <div style="font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#bfdbfe;font-weight:600;margin-top:2px;">IT-Service &amp; Support</div>
    </div>
    <div style="background:#ffffff;padding:28px;font-size:15px;line-height:1.65;color:#1e293b;">
      ${inner}
    </div>
    <div style="background:#f8fafc;padding:22px 28px;border-top:1px solid #e2e8f0;">
      ${signature}
    </div>
    <div style="background:#ffffff;border-radius:0 0 16px 16px;padding:14px 28px;border-top:1px solid #f1f5f9;">
      <div style="font-size:11px;color:#94a3b8;line-height:1.6;">Diese E-Mail wurde von ${company} versendet. Wenn Sie diese Nachricht irrtuemlich erhalten haben, loeschen Sie sie bitte.</div>
    </div>
  </div>
</body></html>`;
}
