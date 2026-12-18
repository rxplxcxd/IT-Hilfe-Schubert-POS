/**
 * Baut eine Roh-MIME-Nachricht (HTML) fuer die Gmail-API.
 *
 * Schutz vor Header-Injection: Kopfzeilenwerte werden von Zeilenumbruechen
 * und Steuerzeichen befreit, Adressen streng geprueft und der Betreff nach
 * RFC 2047 (UTF-8, Base64) kodiert, damit Umlaute korrekt ankommen.
 */

function headerValue(value: string): string {
  return String(value ?? '')
    .replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ')
    .trim();
}

const PLAIN_ADDRESS = /^[^\s@<>,;:"()\[\]\\]+@[^\s@<>,;:"()\[\]\\]+\.[^\s@<>,;:"()\[\]\\]+$/;
const NAMED_ADDRESS = /^([^<>,;"\\]*)<([^\s@<>,;:"()\[\]\\]+@[^\s@<>,;:"()\[\]\\]+\.[^\s@<>,;:"()\[\]\\]+)>$/;

/** Eine einzelne Adresse ("a@b.de" oder "Name <a@b.de>"). Wirft bei ungueltiger Eingabe. */
function addressValue(value: string): string {
  const v = headerValue(value);
  if (PLAIN_ADDRESS.test(v)) return v;
  const named = NAMED_ADDRESS.exec(v);
  if (named) {
    const name = named[1].trim();
    return name ? `${encodeHeaderWord(name)} <${named[2]}>` : named[2];
  }
  throw new Error('Ungültige E-Mail-Adresse');
}

/** Kommagetrennte Empfaengerliste (max. 10), jede Adresse einzeln geprueft. */
function addressList(value: string): string {
  const parts = headerValue(value)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > 10) throw new Error('Ungültige E-Mail-Adresse');
  return parts.map(addressValue).join(', ');
}

const MAX_ENCODED_BYTES = 45; // 45 Bytes -> 60 Base64-Zeichen pro encoded-word (< 75)

export function encodeHeaderWord(value: string): string {
  const v = headerValue(value);
  if (/^[\x20-\x7e]*$/.test(v)) return v;
  const words: string[] = [];
  let chunk = '';
  for (const ch of Array.from(v)) {
    if (chunk && Buffer.byteLength(chunk + ch, 'utf8') > MAX_ENCODED_BYTES) {
      words.push(chunk);
      chunk = '';
    }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, 'utf8').toString('base64')}?=`).join('\r\n ');
}

export function buildRawHtmlEmail(opts: { to: string; from?: string | null; subject: string; html: string }): string {
  const headers = [`To: ${addressList(opts.to)}`];
  if (opts.from && headerValue(opts.from)) headers.push(`From: ${addressValue(opts.from)}`);
  headers.push(
    `Subject: ${encodeHeaderWord(opts.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64',
  );
  const body = Buffer.from(opts.html, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n').trimEnd();
  const message = [...headers, '', body].join('\r\n');
  return Buffer.from(message, 'utf8').toString('base64url');
}
