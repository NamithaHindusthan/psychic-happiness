-- TaskNest: run this once in the Supabase SQL Editor (it is migration 004 followed by 005).

-- =====================================================================
-- TaskNest — Migration 004: task attachments (images and documents, max 10 MB).
-- Run once in Supabase -> SQL Editor AFTER 003.
--
--   * Files live in a PRIVATE storage bucket "attachments"; the app opens them
--     through short-lived signed links.
--   * Any active member can see and add files; only the uploader or an admin
--     can delete one.
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'attachments', 'attachments', false, 10485760,
  array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
    'application/pdf', 'text/plain', 'text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create table public.attachments (
  id            uuid primary key default gen_random_uuid(),
  task_id       uuid not null references public.tasks (id) on delete cascade,
  uploaded_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  file_name     text not null check (char_length(btrim(file_name)) between 1 and 200),
  mime_type     text not null check (char_length(mime_type) between 3 and 150),
  size_bytes    bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  storage_path  text not null unique check (storage_path like task_id::text || '/%'),
  created_at    timestamptz not null default now()
);
create index attachments_task_idx on public.attachments (task_id, created_at);

alter table public.attachments enable row level security;
revoke all on public.attachments from anon, authenticated;
grant select on public.attachments to authenticated;
grant insert (task_id, file_name, mime_type, size_bytes, storage_path) on public.attachments to authenticated;
grant delete on public.attachments to authenticated;

create policy attachments_select on public.attachments for select to authenticated
  using (public.is_active_member());
create policy attachments_insert on public.attachments for insert to authenticated
  with check (public.is_active_member());
create policy attachments_delete on public.attachments for delete to authenticated
  using (public.is_active_member() and (uploaded_by = auth.uid() or public.is_admin()));

-- History + "updated" bump
create function public.attachments_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.log_activity(new.task_id, 'attachment_added', jsonb_build_object('name', new.file_name));
    return new;
  end if;
  if exists (select 1 from public.tasks t where t.id = old.task_id) then
    perform public.log_activity(old.task_id, 'attachment_removed', jsonb_build_object('name', old.file_name));
  end if;
  return old;
end;
$$;
create trigger attachments_log_ins after insert on public.attachments
  for each row execute function public.attachments_log();
create trigger attachments_log_del after delete on public.attachments
  for each row execute function public.attachments_log();
create trigger touch_task_attachments after insert or delete on public.attachments
  for each row execute function public.touch_task();

-- ---------- Storage access (the files themselves) ----------------------
create policy attachments_files_select on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and public.is_active_member());

-- Uploads must go into a folder named after a real task.
create policy attachments_files_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'attachments'
    and public.is_active_member()
    and exists (select 1 from public.tasks t where t.id::text = (storage.foldername(name))[1])
  );

create policy attachments_files_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'attachments'
    and public.is_active_member()
    and (owner = auth.uid() or public.is_admin())
  );


-- =====================================================================
-- TaskNest — Migration 005: notifications inbox + phone push tokens.
-- Run once in Supabase -> SQL Editor AFTER 004.
--
--   * Events create a row per person in `notifications` (the in-app inbox).
--   * Inserting a row is what triggers the push (a Database Webhook calls the
--     `push` Edge Function; see docs/SETUP.md).
--   * You never get a notification for your own action.
-- =====================================================================

create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  task_id     uuid references public.tasks (id) on delete cascade,
  kind        text not null,
  title       text not null,
  body        text not null default '',
  dedupe_key  text,
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create unique index notifications_dedupe_idx on public.notifications (user_id, dedupe_key) where dedupe_key is not null;

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant delete on public.notifications to authenticated;
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = auth.uid() and public.is_active_member());
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = auth.uid() and public.is_active_member())
  with check (user_id = auth.uid());
create policy notifications_delete on public.notifications for delete to authenticated
  using (user_id = auth.uid());

create table public.device_tokens (
  token       text primary key check (char_length(token) between 20 and 500),
  user_id     uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  platform    text not null default 'android',
  updated_at  timestamptz not null default now()
);
create index device_tokens_user_idx on public.device_tokens (user_id);

alter table public.device_tokens enable row level security;
revoke all on public.device_tokens from anon, authenticated;
grant select, delete on public.device_tokens to authenticated;
grant insert (token, platform) on public.device_tokens to authenticated;
create policy device_tokens_select on public.device_tokens for select to authenticated
  using (user_id = auth.uid());
create policy device_tokens_insert on public.device_tokens for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_member());
create policy device_tokens_delete on public.device_tokens for delete to authenticated
  using (user_id = auth.uid());

-- Register (or move) a token to the signed-in user: the same phone may be used by
-- someone else after a sign-out, so a token always belongs to the latest user.
create function public.register_device(p_token text, p_platform text default 'android')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_active_member() then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  insert into public.device_tokens (token, user_id, platform)
  values (p_token, auth.uid(), coalesce(nullif(p_platform, ''), 'android'))
  on conflict (token) do update set user_id = auth.uid(), platform = excluded.platform, updated_at = now();
end;
$$;
revoke all on function public.register_device(text, text) from public, anon;
grant execute on function public.register_device(text, text) to authenticated;

-- ---------- Creating notifications ------------------------------------
create function public.notify(p_user uuid, p_task uuid, p_kind text, p_title text, p_body text,
                              p_dedupe text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user is null or p_user is not distinct from auth.uid() then
    return;
  end if;
  if not exists (select 1 from public.profiles where id = p_user and is_active) then
    return;
  end if;
  insert into public.notifications (user_id, task_id, kind, title, body, dedupe_key)
  values (p_user, p_task, p_kind, left(p_title, 200), left(coalesce(p_body, ''), 300), p_dedupe)
  on conflict do nothing;
end;
$$;
revoke all on function public.notify(uuid, uuid, text, text, text, text) from public, anon, authenticated;

create function public.actor_name()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select nullif(btrim(full_name), '') from public.profiles where id = auth.uid()), 'Someone');
$$;
revoke all on function public.actor_name() from public, anon, authenticated;

-- Assigned
create function public.notify_assigned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare t_title text;
begin
  select title into t_title from public.tasks where id = new.task_id;
  perform public.notify(new.user_id, new.task_id, 'assigned', 'New task for you',
                        public.actor_name() || ' assigned you: ' || t_title);
  return null;
end;
$$;
create trigger notify_assigned_trg after insert on public.task_assignees
  for each row execute function public.notify_assigned();

-- Sent for review
create function public.notify_review_requested()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'in_review' and old.status is distinct from 'in_review' then
    perform public.notify(new.reviewer_id, new.id, 'review_requested', 'Review requested',
                          public.actor_name() || ' sent for review: ' || new.title);
  end if;
  return null;
end;
$$;
create trigger notify_review_requested_trg after update of status on public.tasks
  for each row execute function public.notify_review_requested();

-- Comments, approvals and send-backs
create function public.notify_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks%rowtype;
  who uuid;
  title text;
begin
  select * into t from public.tasks where id = new.task_id;
  title := case new.kind
    when 'review_approved' then 'Task approved'
    when 'review_feedback' then 'Sent back for changes'
    else 'New comment'
  end;
  for who in
    select distinct u from (
      select user_id as u from public.task_assignees where task_id = new.task_id
      union select t.reviewer_id
      union select t.created_by
    ) s where u is not null
  loop
    perform public.notify(who, new.task_id, case new.kind when 'comment' then 'comment' else new.kind end,
                          title, public.actor_name() || ' on ' || t.title || ': ' || new.body);
  end loop;
  return null;
end;
$$;
create trigger notify_comment_trg after insert on public.comments
  for each row execute function public.notify_comment();

-- Reopen requests and answers
create function public.notify_reopen()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t_title text;
  admin_id uuid;
begin
  select title into t_title from public.tasks where id = new.task_id;
  if tg_op = 'INSERT' then
    for admin_id in select id from public.profiles where role = 'admin' and is_active loop
      perform public.notify(admin_id, new.task_id, 'reopen_requested', 'Reopen request',
                            public.actor_name() || ' wants to reopen: ' || t_title);
    end loop;
  elsif new.status <> 'pending' and old.status = 'pending' then
    perform public.notify(new.requested_by, new.task_id, 'reopen_' || new.status,
                          case new.status when 'approved' then 'Reopen approved' else 'Reopen denied' end,
                          t_title || case when new.decision_note <> '' then ': ' || new.decision_note else '' end);
  end if;
  return null;
end;
$$;
create trigger notify_reopen_ins after insert on public.reopen_requests
  for each row execute function public.notify_reopen();
create trigger notify_reopen_upd after update of status on public.reopen_requests
  for each row execute function public.notify_reopen();

-- Due today / tomorrow. Meant to run once a day (see docs/SETUP.md); not callable from the app.
create function public.notify_due_soon(p_today date default (now() at time zone 'Asia/Kolkata')::date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  made integer := 0;
  before integer;
begin
  for r in
    select t.id, t.title, t.due_date, a.user_id
    from public.tasks t
    join public.task_assignees a on a.task_id = t.id
    where t.status <> 'done' and t.due_date in (p_today, p_today + 1)
  loop
    select count(*) into before from public.notifications where user_id = r.user_id;
    perform public.notify(
      r.user_id, r.id, 'due_soon',
      case when r.due_date = p_today then 'Due today' else 'Due tomorrow' end,
      r.title,
      'due:' || r.id || ':' || r.due_date
    );
    made := made + (select count(*) from public.notifications where user_id = r.user_id) - before;
  end loop;
  return made;
end;
$$;
revoke all on function public.notify_due_soon(date) from public, anon, authenticated;
