-- 245_message_reply_threads.sql
-- One reply thread per member on an admin broadcast (plans/bugs/04).
--
-- message_replies had no way to say which member an admin reply answers, so
-- every admin reply on a broadcast was shown to every recipient of it. This
-- adds thread_user_id: the member whose thread a reply is in. The app writes
-- it on every new reply (a member's own id on their replies; the member the
-- admin answers on admin replies) and shows a member only their own replies
-- and the admin replies addressed to them.
--
-- SHARED TABLE: message_replies is also read and written by Work.WitUS
-- (contractor-os). This change is ADDITIVE AND SAFE TO RUN TWICE: one nullable
-- column with no default, one index, IF NOT EXISTS on both. No existing row is
-- changed, nothing is dropped or renamed, and RLS is not touched (members
-- still read only their own rows under "Users read own message replies").
-- Work.WitUS selects named columns and never writes this one, so its rows keep
-- NULL and its behavior does not change.
--
-- Older admin replies on a broadcast keep NULL: they cannot say whom they
-- answered, so CentOS shows them to the admin only. Admin replies on a direct
-- message do not need the column (the message has one reader).

BEGIN;

ALTER TABLE public.message_replies
  ADD COLUMN IF NOT EXISTS thread_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.message_replies.thread_user_id IS
  'The member whose thread this reply is in. NULL on rows written before migration 245 and on Work.WitUS rows.';

CREATE INDEX IF NOT EXISTS idx_message_replies_message_thread
  ON public.message_replies (message_id, thread_user_id);

COMMIT;

-- Checks (read only). Expect: 1, YES, 1.
-- SELECT count(*) AS thread_column FROM information_schema.columns
--   WHERE table_schema = 'public' AND table_name = 'message_replies' AND column_name = 'thread_user_id';
-- SELECT is_nullable AS thread_column_nullable FROM information_schema.columns
--   WHERE table_schema = 'public' AND table_name = 'message_replies' AND column_name = 'thread_user_id';
-- SELECT count(*) AS thread_index FROM pg_indexes
--   WHERE schemaname = 'public' AND indexname = 'idx_message_replies_message_thread';
