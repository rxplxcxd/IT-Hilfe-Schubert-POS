import { prisma } from '@/lib/prisma';
import { sendEmail } from '@/lib/email';
import { newAdminUserHtml } from '@/lib/email-templates';
import { singleLine } from '@/lib/security/html';

/**
 * Informiert den Inhaber (Settings.email) ueber ein neu angelegtes,
 * noch nicht freigegebenes Konto. Best-effort: wirft nie.
 *
 * Wird genau dort aufgerufen, wo der Warte-Datensatz (PENDING) entsteht,
 * also hoechstens einmal pro E-Mail-Adresse (E-Mail ist eindeutig).
 */
export async function notifyAdminOfNewPendingUser(user: { email: string; name?: string | null }): Promise<void> {
  try {
    const settings = await prisma.settings.findUnique({ where: { id: 1 }, select: { email: true } });
    const adminEmail = settings?.email?.trim();
    if (!adminEmail) return;
    await sendEmail({
      to: adminEmail,
      subject: `Neue Registrierungsanfrage: ${singleLine(user.email, 254)}`,
      html: newAdminUserHtml({ name: user.name || '(kein Name)', email: user.email }),
    });
  } catch (error: any) {
    console.error('Admin-Benachrichtigung fehlgeschlagen:', error?.message);
  }
}
