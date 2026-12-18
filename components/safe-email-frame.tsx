'use client';

import { useMemo } from 'react';

/**
 * Zeigt fremdes E-Mail-HTML isoliert an (Schutz vor Stored XSS).
 *
 * - sandbox ohne "allow-scripts": Skripte im E-Mail-HTML laufen nicht.
 * - sandbox ohne "allow-same-origin": Der Inhalt erhaelt einen eigenen,
 *   opaken Ursprung und hat keinen Zugriff auf Cookies, Speicher oder die App.
 * - Links oeffnen in einem neuen Tab (base target=_blank + allow-popups).
 * - Zusaetzliche CSP im Dokument: keine Skripte, Plugins, Formulare oder Frames.
 * - Kein Referrer an externe Bild-/Link-Ziele.
 */

export function buildEmailSrcDoc(html: string): string {
  return [
    '<!DOCTYPE html><html><head><meta charset="utf-8">',
    '<base target="_blank">',
    '<meta name="referrer" content="no-referrer">',
    `<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'">`,
    '<style>',
    "html,body{margin:0;background:#fff;color:#111}",
    "body{padding:8px;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-size:14px;line-height:1.5;overflow-wrap:anywhere}",
    'img{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap}',
    '</style></head><body>',
    html || '',
    '</body></html>',
  ].join('');
}

export function SafeEmailFrame({ html, title = 'E-Mail-Inhalt' }: { html: string; title?: string }) {
  const srcDoc = useMemo(() => buildEmailSrcDoc(html), [html]);
  return (
    <iframe
      title={title}
      srcDoc={srcDoc}
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      className="w-full rounded-md border bg-white"
      style={{ height: '60vh', minHeight: 320 }}
    />
  );
}
