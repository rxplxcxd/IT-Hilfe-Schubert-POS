/**
 * Pruefung von Speicherpfaden und Datei-URLs fuer Uploads (Supabase Storage).
 *
 * Pfade werden ausschliesslich serverseitig in lib/s3.ts erzeugt:
 *   public/uploads/<13-stelliger Zeitstempel>-<bereinigter Name>  (oeffentlich)
 *   uploads/<13-stelliger Zeitstempel>-<bereinigter Name>         (privat, z. B. Personalakte)
 * Von Clients gelieferte Pfade muessen genau diesem Muster entsprechen.
 */

const PUBLIC_PATH_RE = /^public\/uploads\/\d{13}-[A-Za-z0-9._-]{1,200}$/;
const PRIVATE_PATH_RE = /^uploads\/\d{13}-[A-Za-z0-9._-]{1,200}$/;

export function isPublicUploadPath(value: unknown): value is string {
  return typeof value === 'string' && PUBLIC_PATH_RE.test(value) && !value.includes('..');
}

export function isPrivateUploadPath(value: unknown): value is string {
  return typeof value === 'string' && PRIVATE_PATH_RE.test(value) && !value.includes('..');
}

/** Dateiendungen, die ein Browser als Webseite bzw. Skript ausfuehren koennte. */
const BLOCKED_EXTENSIONS = new Set([
  'html', 'htm', 'xhtml', 'shtml', 'xht', 'xml', 'svg', 'svgz', 'js', 'mjs', 'cjs', 'php', 'swf', 'hta',
]);

export function hasBlockedExtension(fileName: unknown): boolean {
  if (typeof fileName !== 'string') return false;
  const match = /\.([A-Za-z0-9]+)\s*$/.exec(fileName);
  return !!match && BLOCKED_EXTENSIONS.has(match[1].toLowerCase());
}

const BLOCKED_CONTENT_TYPES = [/^text\/html/i, /^application\/xhtml/i, /^image\/svg/i, /javascript/i, /^text\/xml/i, /^application\/xml/i];

export function hasBlockedContentType(contentType: unknown): boolean {
  if (typeof contentType !== 'string') return false;
  return BLOCKED_CONTENT_TYPES.some((re) => re.test(contentType.trim()));
}

/** Nur http(s)-URLs als Datei-Links zulassen (keine javascript:/data:-Links). */
export function isSafeFileUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function supabaseOrigin(): string | null {
  try {
    const raw = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
    return raw ? new URL(raw).origin : null;
  } catch {
    return null;
  }
}

/**
 * true, wenn `url` die oeffentliche Abruf-URL unseres Supabase-Speichers fuer
 * genau den Pfad `filePath` ist (Format von getPublicUrl:
 * <SUPABASE_URL>/storage/v1/object/public/<bucket>/<filePath>).
 * So koennen keine fremden Links oder Pfade untergeschoben werden.
 */
export function isOwnPublicFileUrl(url: unknown, filePath: unknown): boolean {
  if (!isSafeFileUrl(url) || !isPublicUploadPath(filePath)) return false;
  const origin = supabaseOrigin();
  if (!origin) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.origin !== origin || parsed.search || parsed.hash) return false;
  const prefix = '/storage/v1/object/public/';
  if (!parsed.pathname.startsWith(prefix)) return false;
  const rest = parsed.pathname.slice(prefix.length); // <bucket>/<filePath>
  const slash = rest.indexOf('/');
  if (slash <= 0) return false;
  const bucket = rest.slice(0, slash);
  if (bucket !== (process.env.SUPABASE_STORAGE_BUCKET || 'uploads')) return false;
  return rest.slice(slash + 1) === filePath;
}

export interface UploadedAttachment {
  url: string;
  filePath: string;
  kind: 'image' | 'video';
  caption: string;
}

/**
 * Prueft Anhaenge aus Client-Anfragen (Tickets/Nachrichten).
 * Liefert null bei ungueltiger Struktur oder zu vielen Eintraegen,
 * sonst nur die gueltigen Anhaenge aus dem eigenen Speicher.
 */
export function sanitizeAttachments(raw: unknown, max = 20): UploadedAttachment[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > max) return null;
  const result: UploadedAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const a = item as Record<string, unknown>;
    if (!isOwnPublicFileUrl(a.url, a.filePath)) return null;
    result.push({
      url: String(a.url),
      filePath: String(a.filePath),
      kind: a.kind === 'video' ? 'video' : 'image',
      caption: typeof a.caption === 'string' ? a.caption.slice(0, 500) : '',
    });
  }
  return result;
}
