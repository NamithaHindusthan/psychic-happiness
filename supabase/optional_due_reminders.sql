-- Optional: daily "due today / due tomorrow" reminders at 08:00 India time (02:30 UTC).
-- First enable the extension: Supabase -> Database -> Extensions -> search "pg_cron" -> turn on.
-- Then run this once.
select cron.schedule('tasknest-due-soon', '30 2 * * *', $$select public.notify_due_soon()$$);
