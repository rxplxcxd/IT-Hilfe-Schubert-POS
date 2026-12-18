import { describe, expect, it } from 'vitest';
import { buildRawHtmlEmail, encodeHeaderWord } from '@/lib/security/mime';

function decode(raw: string) {
  const message = Buffer.from(raw, 'base64url').toString('utf8');
  const [head, ...rest] = message.split('\r\n\r\n');
  return { head, headers: head.split('\r\n'), body: Buffer.from(rest.join('\r\n\r\n').replace(/\r\n/g, ''), 'base64').toString('utf8') };
}

function decodeWords(value: string) {
  return value
    .split(/\r\n /)
    .map((w) => {
      const m = /^=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=$/.exec(w);
      return m ? Buffer.from(m[1], 'base64').toString('utf8') : w;
    })
    .join('');
}

describe('MIME-Nachrichten fuer Gmail', () => {
  it('baut eine gueltige Nachricht mit HTML-Inhalt', () => {
    const m = decode(buildRawHtmlEmail({ to: 'kunde@example.test', from: 'info@example.test', subject: 'Angebot A-1', html: '<p>Hallo</p>' }));
    expect(m.headers).toContain('To: kunde@example.test');
    expect(m.headers).toContain('From: info@example.test');
    expect(m.headers).toContain('Subject: Angebot A-1');
    expect(m.headers).toContain('Content-Transfer-Encoding: base64');
    expect(m.body).toBe('<p>Hallo</p>');
  });

  it('verhindert Header-Injection ueber Betreff und Adressen', () => {
    const m = decode(buildRawHtmlEmail({ to: 'kunde@example.test', subject: 'Hallo\r\nBcc: opfer@example.test', html: 'x' }));
    expect(m.headers.some((h) => /^Bcc:/i.test(h))).toBe(false);
    expect(m.headers.filter((h) => h.startsWith('Subject:'))).toHaveLength(1);
    expect(() => buildRawHtmlEmail({ to: 'kunde@example.test\r\nBcc: opfer@example.test', subject: 'x', html: 'x' })).toThrow();
    expect(() => buildRawHtmlEmail({ to: 'kunde@example.test\nBcc:opfer@example.test', subject: 'x', html: 'x' })).toThrow();
    expect(() => buildRawHtmlEmail({ to: 'keine-adresse', subject: 'x', html: 'x' })).toThrow();
    expect(() => buildRawHtmlEmail({ to: 'a@example.test', from: 'x\r\nBcc: b@example.test', subject: 'x', html: 'x' })).toThrow();
  });

  it('laesst den Absender weg, wenn keiner bekannt ist', () => {
    const m = decode(buildRawHtmlEmail({ to: 'a@example.test', from: '', subject: 'x', html: 'x' }));
    expect(m.headers.some((h) => h.startsWith('From:'))).toBe(false);
  });

  it('kodiert Umlaute im Betreff nach RFC 2047 mit kurzen Woertern', () => {
    const subject = 'Ihre Rechnung über Größenänderung – ' + 'ä'.repeat(80);
    const encoded = encodeHeaderWord(subject);
    for (const word of encoded.split('\r\n ')) expect(word.length).toBeLessThanOrEqual(75);
    expect(decodeWords(encoded)).toBe(subject);
    const m = decode(buildRawHtmlEmail({ to: 'a@example.test', subject, html: 'x' }));
    expect(m.head).toContain('Subject: =?UTF-8?B?');
  });

  it('prueft Empfaengerlisten einzeln und begrenzt sie', () => {
    const m = decode(buildRawHtmlEmail({ to: 'a@example.test, Jörg Muster <b@example.test>', subject: 'x', html: 'x' }));
    const to = m.headers.find((h) => h.startsWith('To:'))!;
    expect(to).toContain('a@example.test, =?UTF-8?B?');
    expect(to).toContain('<b@example.test>');
    const eleven = Array.from({ length: 11 }, (_, i) => `u${i}@example.test`).join(',');
    expect(() => buildRawHtmlEmail({ to: eleven, subject: 'x', html: 'x' })).toThrow();
  });
});
