// app/api/admin/messages/[id]/route.ts
// GET: admin views replies for a message thread
// POST: admin sends a reply to a user in the thread → emails user
//
// Replies to a broadcast are one thread per user (message_replies.thread_user_id,
// migration 245). An admin reply on a broadcast names the user it answers
// (thread_user_id in the body), and only that user sees it.

import { NextRequest, NextResponse } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { getResend } from '@/lib/email/resend';
import { MIGRATION_245_MESSAGE, isMissingThreadColumn, replyThreadUser } from '@/lib/messages/visibility';

function getDb() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

async function getAdminUser() {
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get: (name: string) => cookieStore.get(name)?.value,
        set: (name: string, value: string, options: CookieOptions) => { try { cookieStore.set({ name, value, ...options }); } catch {} },
        remove: (name: string, options: CookieOptions) => { try { cookieStore.set({ name, value: '', ...options }); } catch {} },
      },
    }
  );
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getAdminUser();
  if (!admin || admin.email !== process.env.ADMIN_EMAIL) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const db = getDb();

  const columns = 'id, is_admin, body, media_url, created_at, sender_id';
  const read = () => db.from('message_replies').select(`${columns}, thread_user_id`)
    .eq('message_id', id).order('created_at', { ascending: true });
  const [first, markRead] = await Promise.all([
    read(),
    // Mark all non-admin replies as read
    db.from('message_replies').update({ is_read_by_admin: true }).eq('message_id', id).eq('is_admin', false),
  ]);
  void markRead;
  // Before migration 245 there is no thread_user_id column.
  let replies: Array<Record<string, unknown>> | null = first.data;
  if (isMissingThreadColumn(first.error)) {
    const { data } = await db.from('message_replies').select(columns)
      .eq('message_id', id).order('created_at', { ascending: true });
    replies = data;
  }

  // A name for each person in the thread, so the admin can see whom they answer.
  const userIds = [...new Set((replies ?? []).flatMap((r) => [r.is_admin ? r.thread_user_id : r.sender_id])
    .filter((v): v is string => typeof v === 'string'))];
  const names = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: profiles } = await db.from('profiles').select('id, username, display_name').in('id', userIds);
    for (const p of profiles ?? []) {
      names.set(p.id, p.display_name || (p.username ? `@${p.username}` : 'A member'));
    }
  }
  const labelled = (replies ?? []).map((r) => {
    const who = (r.is_admin ? r.thread_user_id : r.sender_id) as string | null | undefined;
    return { ...r, user_label: who ? (names.get(who) ?? 'A member') : null };
  });

  return NextResponse.json({ replies: labelled });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getAdminUser();
  if (!admin || admin.email !== process.env.ADMIN_EMAIL) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { body, media_url, thread_user_id } = await req.json();
  if (!body?.trim()) return NextResponse.json({ error: 'body is required' }, { status: 400 });

  const db = getDb();

  const { data: msg } = await db.from('admin_messages').select('subject, recipient_scope, recipient_user_id').eq('id', id).maybeSingle();
  if (!msg) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Whose thread this reply is in: the recipient of a direct message, or on a
  // broadcast a user who replied to it. Never everyone.
  let repliers: string[] = [];
  if (msg.recipient_scope !== 'user') {
    const { data: userReplies } = await db
      .from('message_replies')
      .select('sender_id')
      .eq('message_id', id)
      .eq('is_admin', false);
    repliers = (userReplies ?? []).map((r) => r.sender_id).filter((v): v is string => typeof v === 'string');
  }
  const target = replyThreadUser({
    isAdmin: true,
    senderId: admin.id,
    scope: msg.recipient_scope,
    recipientUserId: msg.recipient_user_id,
    requested: thread_user_id,
    repliers,
  });
  if ('error' in target) return NextResponse.json({ error: target.error }, { status: 400 });

  const row = { message_id: id, sender_id: admin.id, is_admin: true, body: body.trim(), media_url: media_url || null, is_read_by_admin: true };
  let { data: reply, error } = await db
    .from('message_replies')
    .insert({ ...row, thread_user_id: target.threadUserId })
    .select('id')
    .single();
  if (isMissingThreadColumn(error)) {
    // Before migration 245 a broadcast reply cannot be addressed to one user.
    if (msg.recipient_scope !== 'user') return NextResponse.json({ error: MIGRATION_245_MESSAGE }, { status: 503 });
    ({ data: reply, error } = await db.from('message_replies').insert(row).select('id').single());
  }

  if (error || !reply) return NextResponse.json({ error: error?.message ?? 'Could not save the reply' }, { status: 500 });

  // Email the recipient of a direct message
  try {
    if (msg.recipient_user_id) {
      const { data: authUser } = await db.auth.admin.getUserById(msg.recipient_user_id);
      const userEmail = authUser?.user?.email;
      const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
      if (userEmail) {
        const resend = getResend();
        await resend.emails.send({
          from: process.env.RESEND_FROM_EMAIL ?? 'admin@centenarianos.com',
          to: userEmail,
          subject: `Re: ${msg.subject}`,
          html: `<p>The CentenarianOS team replied to your message thread:</p>
                 <blockquote style="border-left:3px solid #c026d3;padding-left:12px;color:#374151;">${body}</blockquote>
                 <p><a href="${siteUrl}/dashboard/messages">View in your inbox →</a></p>
                 <p style="color:#9ca3af;font-size:12px;">— CentenarianOS Team</p>`,
        });
      }
    }
  } catch (e) {
    console.error('[admin-message-reply] Email failed:', e);
  }

  return NextResponse.json({ id: reply.id }, { status: 201 });
}
