-- Server-side opt-outs for push notifications the server sends on its own (first user: the daily new-game digest,
-- notification_type 'remix_digest'). A row means "do not send this type to this subject".
--   subject_kind 'token': one device (its FCM token). Anyone holding the token may set or clear it.
--   subject_kind 'user' : every device of a signed-in account (user_notification_tokens.user_id, the Firebase uid).
--                         Only that verified account may set or clear it (web/backend/routes/pushOptOut.routes.js).
-- Opting back in deletes the row. Only the backend's service key touches this table: RLS on, no policies.
CREATE TABLE IF NOT EXISTS public.push_opt_outs (
    notification_type TEXT NOT NULL DEFAULT 'remix_digest' CHECK (notification_type IN ('remix_digest')),
    subject_kind      TEXT NOT NULL CHECK (subject_kind IN ('token', 'user')),
    subject           TEXT NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 4096),
    source            TEXT NOT NULL CHECK (source IN ('android', 'ios', 'web', 'admin')),
    opted_out_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (notification_type, subject_kind, subject)
);

ALTER TABLE public.push_opt_outs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_opt_outs FROM anon, authenticated;
