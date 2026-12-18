/**
 * Schutz vor echten E-Mails aus Vorschau-Umgebungen (Vercel Preview).
 *
 * Eine Preview-Bereitstellung kann dieselbe Datenbank und dieselben
 * Zugangsdaten wie die Produktion verwenden. Damit bei Tests keine echten
 * Kunden oder Mitarbeiter angeschrieben werden, ist der Versand dort
 * standardmaessig gesperrt.
 *
 * Freischalten nur bewusst: Umgebungsvariable PREVIEW_ALLOW_OUTBOUND_EMAIL=true
 * (nur fuer die Preview-Umgebung setzen).
 */

export class OutboundBlockedError extends Error {
  constructor() {
    super('E-Mail-Versand ist in der Vorschau-Umgebung deaktiviert (Schutz vor echten Kundenmails).');
    this.name = 'OutboundBlockedError';
  }
}

export function isOutboundEmailBlocked(): boolean {
  const env = (process.env.VERCEL_ENV || '').toLowerCase();
  if (env !== 'preview') return false;
  return (process.env.PREVIEW_ALLOW_OUTBOUND_EMAIL || '').toLowerCase() !== 'true';
}

/** Wirft OutboundBlockedError, wenn der Versand gesperrt ist. */
export function assertOutboundEmailAllowed(context: string): void {
  if (isOutboundEmailBlocked()) {
    console.warn(`[preview] E-Mail-Versand unterdrueckt: ${context}`);
    throw new OutboundBlockedError();
  }
}
