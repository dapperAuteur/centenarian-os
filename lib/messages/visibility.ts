// lib/messages/visibility.ts
// Which admin messages a user may see, and so reply to.
//
// The inbox (app/api/messages/route.ts) shows a user: broadcasts to everyone
// ('all') or to their subscription status, sent after they signed up, and
// direct messages addressed to them ('user' + recipient_user_id). The replies
// route reads and writes with the service-role client, so it applies the same
// rule here before touching a thread.
//
// Replies to a broadcast are one thread per user (message_replies.thread_user_id,
// migration 245): a user sees their own replies and the admin's answers to them,
// never the admin's answers to someone else.
//
// Pure, no '@/' imports (tests/unit/message-visibility.test.ts).

export interface AdminMessageRow {
  recipient_scope: string | null;
  recipient_user_id?: string | null;
  created_at?: string | null;
}

export interface MessageViewer {
  id: string;
  /** profiles.subscription_status, 'free' when unset. */
  status: string | null | undefined;
  /** auth.users.created_at */
  createdAt: string | null | undefined;
}

/** May this user see the admin message (and its thread)? */
export function canSeeAdminMessage(message: AdminMessageRow | null | undefined, viewer: MessageViewer): boolean {
  if (!message || !viewer.id) return false;
  const scope = message.recipient_scope;
  if (scope === 'user') return !!message.recipient_user_id && message.recipient_user_id === viewer.id;
  const status = viewer.status || 'free';
  if (scope !== 'all' && scope !== status) return false;
  // Broadcasts sent before the user signed up are not in their inbox.
  const sent = Date.parse(message.created_at ?? '');
  const joined = Date.parse(viewer.createdAt ?? '');
  if (Number.isFinite(sent) && Number.isFinite(joined) && sent < joined) return false;
  return true;
}

/** The message_replies columns these rules read. */
export interface ReplyRow {
  is_admin?: boolean | null;
  sender_id?: string | null;
  /** The user whose thread the reply is in (migration 245). NULL on older rows. */
  thread_user_id?: string | null;
}

/**
 * May a non-admin see this reply? Their own replies, and the admin's replies
 * addressed to them, never other users' replies or the admin's answers to other
 * users. A direct message has one reader, so every admin reply in it is theirs.
 * On a broadcast an admin reply is theirs only when its thread_user_id is them:
 * one with no thread (written before migration 245) cannot say whom it answered,
 * so only the admin sees it. The admin sees every reply; routes skip this check
 * for the admin.
 */
export function visibleReply(reply: ReplyRow, viewerId: string, scope: string | null | undefined): boolean {
  if (!viewerId) return false;
  if (reply.is_admin === true) {
    if (scope === 'user') return true;
    return !!reply.thread_user_id && reply.thread_user_id === viewerId;
  }
  return reply.sender_id === viewerId;
}

export interface ReplyThreadInput {
  isAdmin: boolean;
  senderId: string;
  /** admin_messages.recipient_scope */
  scope: string | null | undefined;
  /** admin_messages.recipient_user_id, for a direct message */
  recipientUserId?: string | null;
  /** The thread the admin asked to answer (request body thread_user_id). */
  requested?: unknown;
  /** Users who have replied to this message (non-admin sender ids). */
  repliers: readonly string[];
}

export const CHOOSE_THREAD_MESSAGE =
  'Choose whose reply you are answering, in Admin → Messages. On a broadcast, only the person you answer sees your reply.';

/**
 * The thread a new reply belongs to. A user's reply is in their own thread. The
 * admin's reply on a direct message is in the recipient's thread. On a broadcast
 * the admin must name a user who has replied to it; anything else is refused, so
 * an admin reply can never reach every recipient.
 */
export function replyThreadUser(input: ReplyThreadInput): { threadUserId: string | null } | { error: string } {
  if (!input.isAdmin) return { threadUserId: input.senderId };
  if (input.scope === 'user') return { threadUserId: input.recipientUserId ?? null };
  const requested = typeof input.requested === 'string' ? input.requested : '';
  if (!requested || !input.repliers.includes(requested)) return { error: CHOOSE_THREAD_MESSAGE };
  return { threadUserId: requested };
}

/** True when the error says message_replies.thread_user_id does not exist yet (migration 245 not run). */
export function isMissingThreadColumn(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  const code = error.code ?? '';
  if (code !== '42703' && code !== 'PGRST204') return false;
  return /thread_user_id/.test(error.message ?? '');
}

export const MIGRATION_245_MESSAGE =
  'Replies to a broadcast need migration 245 (supabase/migrations/245_message_reply_threads.sql). Until it runs, answer by direct message.';

/** Escape text for an HTML email body. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
