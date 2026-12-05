// lib/email/send-mail.ts
// Plain-text email from CentenarianOS through Resend, which sends from
// centenarianos.com. BAM's choice (2026-12-05): apps on witus.online send
// through Mailgun; CentenarianOS uses Resend, to show a second tool in the
// ecosystem. Used by the Send a copy notice (plan 78).
//
// Env: RESEND_API_KEY and RESEND_FROM_EMAIL (already used by the other
// CentenarianOS emails). Without the key nothing is sent and the caller is
// told so: email is a notice on top of what the app shows.

import { getResend } from './resend';

export interface MailArgs {
  to: string;
  subject: string;
  text: string;
}

export interface MailResult {
  ok: boolean;
  detail?: string;
}

/** True when Resend's key is set. */
export function mailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY;
}

export async function sendMail(args: MailArgs): Promise<MailResult> {
  if (!mailConfigured()) return { ok: false, detail: 'not_configured' };
  // Fallback sender when RESEND_FROM_EMAIL is not set, the same one the other
  // CentenarianOS emails fall back to.
  const from = process.env.RESEND_FROM_EMAIL ?? 'noreply@centenarianos.com';
  try {
    const { error } = await getResend().emails.send({ from, to: args.to, subject: args.subject, text: args.text });
    return error ? { ok: false, detail: error.name ?? 'resend_error' } : { ok: true };
  } catch {
    return { ok: false, detail: 'network' };
  }
}
