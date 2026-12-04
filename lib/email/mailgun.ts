// lib/email/mailgun.ts
// Mailgun, the ecosystem's mailer (witus-inbox lib/mailgun.ts is the
// reference). New email in CentenarianOS goes through here, never Resend; the
// older Resend senders move over in their own change (plans/future/).
//
// Env: MAILGUN_API_KEY, MAILGUN_DOMAIN, MAILGUN_FROM ("CentenarianOS
// <hello@your-domain>"), and MAILGUN_API_BASE for an EU account. Without the
// key or domain nothing is sent and the caller is told so: email is a notice
// on top of what the app shows, never the only copy.

export interface MailArgs {
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
}

export interface MailResult {
  ok: boolean;
  detail?: string;
}

/** True when Mailgun's key and domain are set. */
export function mailConfigured(): boolean {
  return !!process.env.MAILGUN_API_KEY && !!process.env.MAILGUN_DOMAIN;
}

export async function sendMail(args: MailArgs): Promise<MailResult> {
  const apiKey = process.env.MAILGUN_API_KEY;
  const domain = process.env.MAILGUN_DOMAIN;
  if (!apiKey || !domain) return { ok: false, detail: 'not_configured' };

  // Fallback sender when MAILGUN_FROM is not set: a no-reply address on the
  // sending domain. Set MAILGUN_FROM to the address you want people to see.
  const from = process.env.MAILGUN_FROM || `CentenarianOS <no-reply@${domain}>`;
  // Mailgun's US API; set MAILGUN_API_BASE=https://api.eu.mailgun.net for an EU account.
  const base = (process.env.MAILGUN_API_BASE || 'https://api.mailgun.net').replace(/\/$/, '');

  const body = new URLSearchParams();
  body.set('from', from);
  body.set('to', args.to);
  body.set('subject', args.subject);
  body.set('text', args.text);
  if (args.replyTo) body.set('h:Reply-To', args.replyTo);

  try {
    const res = await fetch(`${base}/v3/${domain}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`api:${apiKey}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
      cache: 'no-store',
    });
    if (!res.ok) return { ok: false, detail: `mailgun_${res.status}` };
    return { ok: true };
  } catch {
    return { ok: false, detail: 'network' };
  }
}
