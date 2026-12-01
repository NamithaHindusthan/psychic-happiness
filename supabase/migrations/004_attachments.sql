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
