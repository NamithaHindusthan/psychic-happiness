-- =====================================================================
-- TaskNest — Migration 003: who assigned / who updated, and the "Done is locked" rule.
-- Run once in Supabase -> SQL Editor AFTER 002.
--
--   * task_assignees remembers WHO assigned each person and WHEN (cannot be forged).
--   * tasks remembers who last changed it (updated_by); assignee, checklist and
--     comment changes also bump "updated".
--   * A Done task cannot leave Done except by an admin. Members send a
--     "reopen request" with a reason; an admin approves or denies it.
-- =====================================================================

-- ---------- Who assigned / who updated --------------------------------
alter table public.task_assignees
  add column assigned_by uuid references public.profiles (id) on delete set null default auth.uid();

-- Only the two real columns can be sent by the app, so assigned_by is always the caller.
revoke insert on public.task_assignees from authenticated;
grant insert (task_id, user_id) on public.task_assignees to authenticated;

alter table public.tasks
  add column updated_by uuid references public.profiles (id) on delete set null default auth.uid();

-- Bumps "updated" on the task when assignees / checklist / comments change.
create function public.touch_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  tid uuid := coalesce(new.task_id, old.task_id);
begin
  update public.tasks set updated_at = now() where id = tid;
  return null;
end;
$$;
revoke all on function public.touch_task() from public, anon, authenticated;

create trigger touch_task_assignees after insert or delete on public.task_assignees
  for each row execute function public.touch_task();
create trigger touch_task_checklist after insert or update or delete on public.checklist_items
  for each row execute function public.touch_task();
create trigger touch_task_comments after insert on public.comments
  for each row execute function public.touch_task();

-- ---------- Reopen requests -------------------------------------------
create table public.reopen_requests (
  id            uuid primary key default gen_random_uuid(),
  task_id       uuid not null references public.tasks (id) on delete cascade,
  requested_by  uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  reason        text not null check (char_length(btrim(reason)) between 1 and 1000),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  decided_by    uuid references public.profiles (id) on delete set null,
  decision_note text not null default '',
  created_at    timestamptz not null default now(),
  decided_at    timestamptz
);
create unique index reopen_one_pending_per_task on public.reopen_requests (task_id) where status = 'pending';
create index reopen_task_idx on public.reopen_requests (task_id, created_at);

alter table public.reopen_requests enable row level security;
revoke all on public.reopen_requests from anon, authenticated;
grant select on public.reopen_requests to authenticated;
create policy reopen_select on public.reopen_requests for select to authenticated
  using (public.is_active_member());
-- No direct writes: requests and decisions go through the two functions below.

-- ---------- The lock ---------------------------------------------------
create or replace function public.tasks_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  privileged boolean;
begin
  new.updated_by := caller;

  if new.status is distinct from old.status then
    privileged := public.is_admin() or (old.reviewer_id is not null and caller = old.reviewer_id);

    if old.status = 'done' and not public.is_admin() then
      raise exception 'This task is done. Ask an admin to reopen it.' using errcode = '42501';
    end if;

    if new.status = 'in_review' and new.reviewer_id is null then
      raise exception 'Set a reviewer before sending this task for review.';
    end if;

    if old.status = 'in_review' and not privileged then
      raise exception 'Only the reviewer can approve or send back this task.' using errcode = '42501';
    end if;

    if new.status = 'done' and old.status <> 'in_review'
       and old.reviewer_id is not null and not privileged then
      raise exception 'This task needs a review before it can be marked done.' using errcode = '42501';
    end if;

    new.completed_at := case when new.status = 'done' then now() else null end;
  end if;

  -- Changing the reviewer of a task that is in review is reserved for admins and the old reviewer.
  if old.status = 'in_review' and new.status = 'in_review'
     and new.reviewer_id is distinct from old.reviewer_id
     and not (public.is_admin() or caller = old.reviewer_id or caller = old.created_by) then
    raise exception 'Only the reviewer, the creator or an admin can change the reviewer during review.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- If an admin reopens a task directly, close any waiting request.
create function public.close_reopen_requests()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'done' and new.status <> 'done' then
    update public.reopen_requests
    set status = 'approved', decided_by = auth.uid(), decided_at = now(), decision_note = 'Reopened by an admin'
    where task_id = new.id and status = 'pending';
  end if;
  return null;
end;
$$;
revoke all on function public.close_reopen_requests() from public, anon, authenticated;

create trigger tasks_close_reopen after update of status on public.tasks
  for each row execute function public.close_reopen_requests();

-- ---------- Request / decide ------------------------------------------
create function public.request_reopen(p_task uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks%rowtype;
  why text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_active_member() then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  select * into t from public.tasks where id = p_task;
  if not found then
    raise exception 'Task not found.' using errcode = 'P0002';
  end if;
  if t.status <> 'done' then
    raise exception 'Only a finished task needs a reopen request.';
  end if;
  if why = '' then
    raise exception 'Tell the admin why this task needs to be reopened.';
  end if;
  if exists (select 1 from public.reopen_requests where task_id = p_task and status = 'pending') then
    raise exception 'A reopen request is already waiting for an admin.';
  end if;

  insert into public.reopen_requests (task_id, requested_by, reason) values (p_task, auth.uid(), left(why, 1000));
  perform public.log_activity(p_task, 'reopen_requested', jsonb_build_object('reason', left(why, 1000)));
end;
$$;
revoke all on function public.request_reopen(uuid, text) from public, anon;
grant execute on function public.request_reopen(uuid, text) to authenticated;

create function public.decide_reopen(p_request uuid, p_approve boolean, p_note text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reopen_requests%rowtype;
  note text := btrim(coalesce(p_note, ''));
begin
  if not public.is_admin() then
    raise exception 'Only admins can do that.' using errcode = '42501';
  end if;
  select * into r from public.reopen_requests where id = p_request for update;
  if not found then
    raise exception 'Request not found.' using errcode = 'P0002';
  end if;
  if r.status <> 'pending' then
    raise exception 'This request has already been answered.';
  end if;

  update public.reopen_requests
  set status = case when p_approve then 'approved' else 'denied' end,
      decided_by = auth.uid(), decided_at = now(), decision_note = left(note, 1000)
  where id = p_request;

  if p_approve then
    update public.tasks set status = 'in_progress' where id = r.task_id and status = 'done';
    perform public.log_activity(r.task_id, 'reopen_approved', jsonb_build_object('requested_by', r.requested_by));
  else
    perform public.log_activity(r.task_id, 'reopen_denied', jsonb_build_object('requested_by', r.requested_by));
  end if;
end;
$$;
revoke all on function public.decide_reopen(uuid, boolean, text) from public, anon;
grant execute on function public.decide_reopen(uuid, boolean, text) to authenticated;
