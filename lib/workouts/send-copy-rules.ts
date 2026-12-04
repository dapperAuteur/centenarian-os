// lib/workouts/send-copy-rules.ts
// The pure rules of sending a copy of a workout, a collection or a program to
// someone by email (plan 78): checking the request, the daily limits, and the
// notice email. lib/workouts/send-copy-server.ts does the database work.
//
// Pure, with no imports, so it loads under `node --test --experimental-strip-types`.

export const SEND_KINDS = ['workout', 'collection', 'program'] as const;
export type SendKind = (typeof SEND_KINDS)[number];

export const KIND_WORDS: Record<SendKind, string> = { workout: 'workout', collection: 'collection of workouts', program: 'program' };

/** Copies one account may send in 24 hours, and how many of them to emails with no account yet. */
export const DAILY_LIMIT = 30;
export const DAILY_NEW_EMAIL_LIMIT = 10;
export const MESSAGE_MAX = 500;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface SendRequest {
  kind: SendKind;
  /** The template or program id; the collection's name for a collection. */
  target: string;
  email: string;
  message: string | null;
}

export type Checked = { ok: true; value: SendRequest } | { ok: false; error: string };

export const NOT_OWNED_TICK =
  'Tick "I own this or wrote it" to send it. Something you bought or copied cannot be sent: the other person gets their own copy where you got yours.';

/** Checks a send request body: { kind, id | collection, email, message?, owns }. */
export function checkSendRequest(body: Record<string, unknown>): Checked {
  const kind = body.kind;
  if (kind !== 'workout' && kind !== 'collection' && kind !== 'program') return { ok: false, error: 'Choose a workout, a collection or a program to send.' };
  const target = kind === 'collection' ? body.collection : body.id;
  if (typeof target !== 'string' || !target.trim()) return { ok: false, error: `That ${KIND_WORDS[kind]} was not found.` };
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!EMAIL.test(email) || email.length > 254) return { ok: false, error: 'Type the email address of the person to send it to.' };
  const message = typeof body.message === 'string' && body.message.trim() ? body.message.trim() : null;
  if (message && message.length > MESSAGE_MAX) return { ok: false, error: `Keep the message under ${MESSAGE_MAX} characters.` };
  if (body.owns !== true) return { ok: false, error: NOT_OWNED_TICK };
  return { ok: true, value: { kind, target: target.trim(), email, message } };
}

export interface NoticeInput {
  kind: SendKind;
  name: string;
  senderName: string;
  message: string | null;
  /** The recipient's email, and whether an account uses it. */
  to: string;
  hasAccount: boolean;
  /** The app's address, such as https://www.centenarianos.com. */
  baseUrl: string;
}

/** The notice email: subject and plain text. */
export function noticeEmail(n: NoticeInput): { subject: string; text: string } {
  const word = KIND_WORDS[n.kind];
  const base = n.baseUrl.replace(/\/$/, '');
  const inbox = `${base}/dashboard/shared-training`;
  const lines = [
    `${n.senderName} sent you a copy of the ${word} "${n.name}" on CentenarianOS.`,
    '',
  ];
  if (n.message) lines.push(`Their message: ${n.message}`, '');
  if (n.hasAccount) {
    lines.push(`To get it, open ${inbox} and choose Accept. Your copy is yours to change or delete.`);
  } else {
    lines.push(
      `To get it, sign up for a free CentenarianOS account with this email address (${n.to}): ${base}/signup`,
      `Then open ${inbox} and choose Accept. Your copy is yours to change or delete.`,
    );
  }
  lines.push('', `If you do not know ${n.senderName}, ignore this email. Nothing is added to an account unless it is accepted.`);
  return { subject: `${n.senderName} sent you a ${word}: ${n.name}`.slice(0, 200), text: lines.join('\n') };
}
