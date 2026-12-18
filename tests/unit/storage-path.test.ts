import { afterEach, describe, expect, it } from 'vitest';
import {
  hasBlockedContentType,
  hasBlockedExtension,
  isOwnPublicFileUrl,
  isPrivateUploadPath,
  isPublicUploadPath,
  sanitizeAttachments,
} from '@/lib/security/storage-path';

const PATH = 'public/uploads/1765000000000-foto_1.jpg';
const URL_OK = `https://test-project.supabase.co/storage/v1/object/public/uploads/${PATH}`;

afterEach(() => {
  delete process.env.SUPABASE_STORAGE_BUCKET;
});

describe('Upload-Pfade', () => {
  it('akzeptiert nur serverseitig erzeugte Pfade', () => {
    expect(isPublicUploadPath(PATH)).toBe(true);
    expect(isPrivateUploadPath('uploads/1765000000000-vertrag.pdf')).toBe(true);
    for (const bad of [
      'public/uploads/../uploads/1765000000000-vertrag.pdf',
      'uploads/1765000000000-vertrag.pdf',
      'public/uploads/123-x.jpg',
      'public/uploads/1765000000000-a b.jpg',
      'public/uploads/1765000000000-x.jpg/../../secret',
      '/public/uploads/1765000000000-x.jpg',
      'public/uploads/1765000000000-..',
    ]) {
      expect(isPublicUploadPath(bad), bad).toBe(false);
    }
    expect(isPrivateUploadPath('public/uploads/1765000000000-x.jpg')).toBe(false);
  });

  it('sperrt ausfuehrbare Dateitypen', () => {
    for (const name of ['a.html', 'b.HTM', 'c.svg', 'd.js', 'e.xhtml', 'f.xml', 'g.php']) expect(hasBlockedExtension(name), name).toBe(true);
    for (const name of ['a.jpg', 'b.png', 'c.pdf', 'd.mp4', 'e']) expect(hasBlockedExtension(name), name).toBe(false);
    for (const type of ['text/html', 'image/svg+xml', 'application/javascript', 'text/javascript', 'application/xhtml+xml', 'text/xml']) {
      expect(hasBlockedContentType(type), type).toBe(true);
    }
    expect(hasBlockedContentType('image/jpeg')).toBe(false);
  });
});

describe('Eigene oeffentliche Datei-URLs (IDOR/Fremdlinks)', () => {
  it('akzeptiert genau die URL des eigenen Speichers fuer den Pfad', () => {
    expect(isOwnPublicFileUrl(URL_OK, PATH)).toBe(true);
  });

  it('lehnt fremde Hosts, andere Pfade, Buckets und Zusaetze ab', () => {
    const bad: [string, string][] = [
      [URL_OK.replace('test-project', 'attacker'), PATH],
      ['https://evil.example/storage/v1/object/public/uploads/' + PATH, PATH],
      [URL_OK, 'public/uploads/1765000000001-anderes.jpg'],
      [URL_OK.replace('/uploads/public', '/other/public'), PATH],
      [URL_OK + '?download=1', PATH],
      [URL_OK + '#x', PATH],
      ['javascript:alert(1)', PATH],
      [URL_OK.replace('/object/public/', '/object/sign/'), PATH],
      [URL_OK.replace('https:', 'http:'), PATH],
    ];
    for (const [url, path] of bad) expect(isOwnPublicFileUrl(url, path), url).toBe(false);
  });

  it('beruecksichtigt einen abweichenden Bucket-Namen', () => {
    process.env.SUPABASE_STORAGE_BUCKET = 'dateien';
    expect(isOwnPublicFileUrl(URL_OK, PATH)).toBe(false);
    expect(isOwnPublicFileUrl(URL_OK.replace('/public/uploads/public', '/public/dateien/public'), PATH)).toBe(true);
  });
});

describe('Ticket-Anhaenge', () => {
  it('liefert bereinigte Anhaenge', () => {
    expect(sanitizeAttachments(undefined)).toEqual([]);
    expect(sanitizeAttachments([{ url: URL_OK, filePath: PATH, kind: 'video', caption: 'x'.repeat(600), extra: 'weg' }])).toEqual([
      { url: URL_OK, filePath: PATH, kind: 'video', caption: 'x'.repeat(500) },
    ]);
  });

  it('lehnt ungueltige Strukturen, Fremdlinks und zu viele Anhaenge ab', () => {
    expect(sanitizeAttachments('x')).toBeNull();
    expect(sanitizeAttachments([null])).toBeNull();
    expect(sanitizeAttachments([{ url: 'javascript:alert(1)', filePath: PATH }])).toBeNull();
    expect(sanitizeAttachments([{ url: 'https://evil.example/x.jpg', filePath: PATH }])).toBeNull();
    expect(sanitizeAttachments(Array.from({ length: 21 }, () => ({ url: URL_OK, filePath: PATH })))).toBeNull();
  });
});
