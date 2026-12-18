import { describe, expect, it } from 'vitest';
import { escapeHtml, escapeMultiline, safeHttpUrl, singleLine } from '@/lib/security/html';
import { safeRedirectPath } from '@/lib/security/redirect';
import {
  accessApprovedHtml,
  appointmentAdminHtml,
  appointmentCustomerHtml,
  inviteEmployeeHtml,
  newAdminUserHtml,
  newTicketAdminHtml,
  outgoingEmailHtml,
  ticketDeadlineReminderHtml,
  ticketReplyHtml,
  welcomeEmployeeHtml,
} from '@/lib/email-templates';

const XSS = [
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '"><svg onload=alert(1)>',
  "' onmouseover='alert(1)",
  '<a href="https://phish.example">Jetzt Passwort bestätigen</a>',
];

/** Kein aktives HTML aus Angreiferhand im Ergebnis. */
function expectNoInjection(html: string) {
  expect(html).not.toMatch(/<script/i);
  expect(html).not.toMatch(/<img src=x/i);
  expect(html).not.toMatch(/<svg/i);
  expect(html).not.toContain('href="https://phish.example"');
  expect(html).not.toContain("' onmouseover='");
  expect(html).not.toContain('" onmouseover="');
}

describe('Escaping-Hilfen', () => {
  it('escaped alle HTML-Sonderzeichen', () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&\`</a>`)).toBe('&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&#96;&lt;/a&gt;');
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(5)).toBe('5');
    expect(escapeMultiline('a<b>\r\nc')).toBe('a&lt;b&gt;<br>c');
  });

  it('laesst nur http(s)-Links zu', () => {
    for (const bad of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)', '//evil.example', 'file:///etc/passwd', '', null, 42]) {
      expect(safeHttpUrl(bad as any), String(bad)).toBe('');
    }
    expect(safeHttpUrl('https://test-project.supabase.co/a.png')).toBe('https://test-project.supabase.co/a.png');
  });

  it('entfernt Zeilenumbrueche und Steuerzeichen aus Einzeilern', () => {
    expect(singleLine('Betreff\r\nBcc: x@example.test')).toBe('Betreff Bcc: x@example.test');
    expect(singleLine('a\u0000b\tc', 3)).toBe('a b');
  });
});

describe('Weiterleitung nach dem Login (Open Redirect)', () => {
  it('erlaubt nur interne Pfade', () => {
    expect(safeRedirectPath('/kunden?tab=2#x')).toBe('/kunden?tab=2#x');
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'evil.example', '/login', '/register?x=1', 'javascript:alert(1)', '/\u0000x', null, undefined]) {
      expect(safeRedirectPath(bad as any, '/'), String(bad)).toBe('/');
    }
  });
});

describe('E-Mail-Vorlagen sind gegen HTML-Injection geschuetzt', () => {
  it.each(XSS)('Terminmails mit %s', (payload) => {
    const data = {
      customerName: payload,
      customerPhone: payload,
      customerEmail: payload,
      address: payload,
      description: payload,
      date: '2026-12-21',
      startTime: '08:00',
      endTime: '18:00',
      companyName: payload,
      ownerName: payload,
      phone: payload,
    };
    expectNoInjection(appointmentCustomerHtml(data));
    expectNoInjection(appointmentAdminHtml(data));
  });

  it('Kundenbestaetigung enthaelt weder Adresse noch Anliegen (kein Missbrauch als Spam-Relais)', () => {
    const html = appointmentCustomerHtml({
      customerName: 'Erika Mustermann',
      customerPhone: '0301234567',
      address: 'ADRESSE_MARKER',
      description: 'ANLIEGEN_MARKER',
      date: '2026-12-21',
      startTime: '08:00',
      endTime: '18:00',
    });
    expect(html).not.toContain('ADRESSE_MARKER');
    expect(html).not.toContain('ANLIEGEN_MARKER');
    expect(html).toContain('Montag, 21. Dezember 2026');
  });

  it.each(XSS)('Mitarbeiter-, Ticket- und Einladungsmails mit %s', (payload) => {
    expectNoInjection(newAdminUserHtml({ name: payload, email: payload }));
    expectNoInjection(accessApprovedHtml({ name: payload }));
    expectNoInjection(newTicketAdminHtml({ ticketNumber: payload, subject: payload, employeeName: payload, priority: payload, description: payload }));
    expectNoInjection(ticketReplyHtml({ ticketNumber: payload, subject: payload, authorName: payload, body: payload }));
    expectNoInjection(ticketDeadlineReminderHtml({ ticketNumber: payload, subject: payload, employeeName: payload, dueDate: '2026-12-21T10:00:00Z', stage: 'overdue' }));
    expectNoInjection(inviteEmployeeHtml({ name: payload, inviteUrl: `https://www.ithilfeschubert.xyz/invite/${payload}` }));
    expectNoInjection(welcomeEmployeeHtml({ name: payload, employeeNo: 3, firmEmail: payload }));
  });

  it.each(XSS)('Signatur ausgehender Mails mit %s', (payload) => {
    const html = outgoingEmailHtml('Hallo', {
      senderName: payload,
      position: payload,
      phone: payload,
      email: payload,
      companyName: payload,
      street: payload,
      zip: payload,
      city: payload,
      website: payload,
    });
    expectNoInjection(html);
  });

  it('verlinkt in der Signatur keine javascript:-Adressen', () => {
    const html = outgoingEmailHtml('Hallo', { website: 'javascript:alert(1)', email: 'javascript:alert(1)', phone: 'javascript:alert(1)' });
    expect(html).not.toMatch(/href="(https:\/\/)?javascript/i);
    expect(html).not.toContain('href="mailto:javascript');
    const ok = outgoingEmailHtml('Hallo', { website: 'www.ithilfeschubert.xyz', email: 'info@example.test', phone: '+49 30 123' });
    expect(ok).toContain('href="https://www.ithilfeschubert.xyz"');
    expect(ok).toContain('href="mailto:info@example.test"');
    expect(ok).toContain('href="tel:+4930123"');
  });

  it('wandelt Klartext im Mailtext sicher um', () => {
    const html = outgoingEmailHtml('Zeile 1\nZeile 2 & mehr', {});
    expect(html).toContain('Zeile 1<br>Zeile 2 &amp; mehr');
  });
});
