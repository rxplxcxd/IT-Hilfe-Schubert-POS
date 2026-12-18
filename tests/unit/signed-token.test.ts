import { afterEach, describe, expect, it } from 'vitest';
import {
  checkQuoteToken,
  createOAuthState,
  createQuoteToken,
  isSigningConfigured,
  QUOTE_TOKEN_TTL_SECONDS,
  sign,
  verifyOAuthState,
} from '@/lib/security/signed-token';

const SAVED = { app: process.env.APP_SIGNING_SECRET, service: process.env.SUPABASE_SERVICE_ROLE_KEY };
afterEach(() => {
  process.env.APP_SIGNING_SECRET = SAVED.app;
  process.env.SUPABASE_SERVICE_ROLE_KEY = SAVED.service;
});

const NOW = Date.parse('2026-12-17T12:00:00Z');

function flip(ch: string) {
  return ch === 'A' ? 'B' : 'A';
}

describe('Angebots-Token', () => {
  it('ist gueltig fuer genau dieses Angebot', () => {
    const t = createQuoteToken(42, NOW);
    expect(t).toMatch(/^v1\.\d{10}\.[A-Za-z0-9_-]{43}$/);
    expect(checkQuoteToken(42, t, NOW)).toBe('valid');
    expect(checkQuoteToken(43, t, NOW)).toBe('invalid');
    expect(checkQuoteToken(4, t, NOW)).toBe('invalid');
  });

  it('lehnt fehlende, kaputte und manipulierte Token ab', () => {
    const t = createQuoteToken(42, NOW);
    const [v, exp, sig] = t.split('.');
    expect(checkQuoteToken(42, null, NOW)).toBe('missing');
    expect(checkQuoteToken(42, '', NOW)).toBe('missing');
    const manipulated = [
      'abc',
      `${v}.${exp}`,
      `v2.${exp}.${sig}`,
      `${v}.${Number(exp) + 1}.${sig}`, // Ablauf verlaengert
      `${v}.${exp}.${flip(sig[0])}${sig.slice(1)}`, // Signatur veraendert
      `${v}.${exp}.${sig}x`,
      `${v}.${exp}.${sig}.extra`,
      `${v}.-1.${sig}`,
      `${v}.${exp}.${'A'.repeat(43)}`,
      `${v}.${exp}.<script>`,
      '1', // altes Format ohne Signatur
    ];
    for (const token of manipulated) expect(checkQuoteToken(42, token, NOW), token).toBe('invalid');
  });

  it('laeuft nach der Gueltigkeitsdauer ab', () => {
    const t = createQuoteToken(42, NOW, 60);
    expect(checkQuoteToken(42, t, NOW + 60_000)).toBe('valid');
    expect(checkQuoteToken(42, t, NOW + 61_000)).toBe('expired');
    const long = createQuoteToken(42, NOW);
    expect(checkQuoteToken(42, long, NOW + (QUOTE_TOKEN_TTL_SECONDS - 1) * 1000)).toBe('valid');
    expect(checkQuoteToken(42, long, NOW + (QUOTE_TOKEN_TTL_SECONDS + 1) * 1000)).toBe('expired');
  });

  it('meldet einen abgelaufenen, aber gefaelschten Token als ungueltig (nicht als abgelaufen)', () => {
    const t = createQuoteToken(42, NOW, 60);
    const [v, exp, sig] = t.split('.');
    expect(checkQuoteToken(42, `${v}.${exp}.${flip(sig[0])}${sig.slice(1)}`, NOW + 3_600_000)).toBe('invalid');
  });

  it('bleibt gueltig, wenn APP_SIGNING_SECRET spaeter gesetzt wird', () => {
    delete process.env.APP_SIGNING_SECRET;
    const t = createQuoteToken(7, NOW); // signiert mit dem vorhandenen Server-Geheimnis
    process.env.APP_SIGNING_SECRET = 'a-new-explicit-secret-for-tests-0123456789abcdef';
    expect(checkQuoteToken(7, t, NOW)).toBe('valid');
  });

  it('ist ohne Schluessel gesperrt (fail-closed)', () => {
    const t = createQuoteToken(42, NOW);
    delete process.env.APP_SIGNING_SECRET;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(isSigningConfigured()).toBe(false);
    expect(() => createQuoteToken(42, NOW)).toThrow('SIGNING_KEY_MISSING');
    expect(checkQuoteToken(42, t, NOW)).toBe('invalid');
  });

  it('ignoriert zu kurze Schluessel', () => {
    process.env.APP_SIGNING_SECRET = 'zu-kurz';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'kurz';
    expect(isSigningConfigured()).toBe(false);
  });
});

describe('Gmail-OAuth-state', () => {
  it('gilt nur fuer den angemeldeten Nutzer und nur 15 Minuten', () => {
    const s = createOAuthState(14, NOW);
    expect(verifyOAuthState(s, 14, NOW)).toBe(true);
    expect(verifyOAuthState(s, 15, NOW)).toBe(false);
    expect(verifyOAuthState(s, 14, NOW + 15 * 60_000)).toBe(true);
    expect(verifyOAuthState(s, 14, NOW + 15 * 60_000 + 1000)).toBe(false);
  });

  it('lehnt manipulierte oder alte state-Werte ab', () => {
    const s = createOAuthState(14, NOW);
    const [v, uid, exp, sig] = s.split('.');
    for (const bad of [
      '14', // altes Format: nur die Nutzer-ID
      '',
      `${v}.15.${exp}.${sig}`,
      `${v}.${uid}.${Number(exp) + 600}.${sig}`,
      `${v}.${uid}.${exp}.${flip(sig[0])}${sig.slice(1)}`,
      `${v}.${uid}.${exp}`,
    ]) {
      expect(verifyOAuthState(bad, bad.startsWith('v1.15') ? 15 : 14, NOW), bad).toBe(false);
    }
    expect(verifyOAuthState(null, 14, NOW)).toBe(false);
  });

  it('trennt die Verwendungszwecke (Angebots-Signatur gilt nicht als OAuth-state)', () => {
    const quote = createQuoteToken(14, NOW);
    const [, exp, sig] = quote.split('.');
    expect(verifyOAuthState(`v1.14.${exp}.${sig}`, 14, NOW)).toBe(false);
    expect(sign('a', 'x')).not.toBe(sign('b', 'x'));
  });
});
