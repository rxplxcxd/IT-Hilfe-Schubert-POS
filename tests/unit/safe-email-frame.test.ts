import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildEmailSrcDoc, SafeEmailFrame } from '@/components/safe-email-frame';

describe('Anzeige fremder E-Mails (Stored XSS)', () => {
  it('rendert den Inhalt in einem Sandbox-iframe ohne Skripte und ohne eigenen Ursprung', () => {
    const markup = renderToStaticMarkup(createElement(SafeEmailFrame, { html: '<script>parent.document.cookie</script><img src=x onerror=alert(1)>' }));
    const sandbox = /sandbox="([^"]*)"/.exec(markup)?.[1];
    expect(sandbox).toBeDefined();
    expect(sandbox).not.toContain('allow-scripts');
    expect(sandbox).not.toContain('allow-same-origin');
    expect(sandbox).not.toContain('allow-top-navigation');
    expect(sandbox).not.toContain('allow-forms');
    // HTML-Attributnamen sind nicht case-sensitiv (React 18 rendert "referrerPolicy").
    expect(markup).toMatch(/referrerpolicy="no-referrer"/i);
    // Der Inhalt steht nur escaped im srcdoc-Attribut, nicht als echtes Markup in der App
    expect(markup).not.toMatch(/<script/i);
    expect(markup).not.toMatch(/<img/i);
  });

  it('setzt im Dokument eine CSP ohne Skripte', () => {
    const doc = buildEmailSrcDoc('<p>Hallo</p>');
    expect(doc).toContain(`script-src 'none'`);
    expect(doc).toContain(`object-src 'none'`);
    expect(doc).toContain(`form-action 'none'`);
    expect(doc).toContain('<base target="_blank">');
    expect(doc).toContain('<p>Hallo</p>');
  });
});
