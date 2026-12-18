import { afterEach, describe, expect, it, vi } from 'vitest';
import { isOutboundEmailBlocked, OutboundBlockedError } from '@/lib/security/outbound';

afterEach(() => {
  delete process.env.VERCEL_ENV;
  delete process.env.PREVIEW_ALLOW_OUTBOUND_EMAIL;
});

describe('Kein E-Mail-Versand aus der Vercel-Preview', () => {
  it('sperrt nur die Preview und nur ohne ausdrueckliche Freigabe', () => {
    expect(isOutboundEmailBlocked()).toBe(false); // lokal
    process.env.VERCEL_ENV = 'production';
    expect(isOutboundEmailBlocked()).toBe(false);
    process.env.VERCEL_ENV = 'preview';
    expect(isOutboundEmailBlocked()).toBe(true);
    process.env.PREVIEW_ALLOW_OUTBOUND_EMAIL = 'TRUE';
    expect(isOutboundEmailBlocked()).toBe(false);
    process.env.PREVIEW_ALLOW_OUTBOUND_EMAIL = '1';
    expect(isOutboundEmailBlocked()).toBe(true);
  });

  it('der echte Resend-Versand bricht in der Preview vor jedem Netzwerkzugriff ab', async () => {
    const real = await vi.importActual<typeof import('@/lib/email')>('@/lib/email');
    process.env.VERCEL_ENV = 'preview';
    await expect(real.sendEmail({ to: 'kunde@example.test', subject: 'x', html: 'x' })).rejects.toBeInstanceOf(OutboundBlockedError);
    delete process.env.VERCEL_ENV;
    // ohne Preview, aber auch ohne API-Schluessel: ebenfalls kein Versand
    await expect(real.sendEmail({ to: 'kunde@example.test', subject: 'x', html: 'x' })).rejects.toThrow('RESEND_API_KEY');
  });
});
