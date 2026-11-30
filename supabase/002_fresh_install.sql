-- TaskNest Stage 2: clean install. Safe to run more than once.
-- It first removes any half-installed Stage 2 pieces (there is no task data yet), then installs fresh.
drop table if exists public.activity, public.comments, public.checklist_items, public.task_assignees, public.tasks, public.projects cascade;
drop function if exists public.review_task(uuid, boolean, text);
drop function if exists public.log_activity(uuid, text, jsonb);
drop function if exists public.tasks_guard();
drop function if exists public.tasks_log_insert();
drop function if exists public.tasks_log_update();
drop function if exists public.assignees_log();
drop function if exists public.comments_log();
drop type if exists public.task_status cascade;
drop type if exists public.task_priority cascade;

-- =====================================================================
-- TaskNest — Migration 002: projects, tasks, assignees, review flow,
-- checklist, comments, activity history. Row Level Security everywhere.
--
-- Run once in Supabase -> SQL Editor AFTER 001_auth_profiles.sql.
--
-- Access model (small trusted team)
--   * Any ACTIVE member can see every project and task, and can create/edit them.
--   * Removed (inactive) members see and change nothing.
--   * Deleting: a task by its creator or an admin; a project by its creator or an admin.
--   * Review flow is enforced by the database, not just the app:
--       - a task can only be sent "In Review" if it has a reviewer;
--       - only the reviewer (or an admin) can approve or send back;
--       - a task with a reviewer cannot jump to Done without review (except reviewer/admin).
-- =====================================================================

create type public.task_status   as enum ('todo', 'in_progress', 'in_review', 'done');
create type public.task_priority as enum ('low', 'medium', 'high', 'urgent');

-- ---------- Tables ---------------------------------------------------
create table public.projects (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  color       text not null default '#5B2A52' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  archived    boolean not null default false,
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);

create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects (id) on delete cascade,
  title         text not null check (char_length(btrim(title)) between 1 and 200),
  description   text not null default '' check (char_length(description) <= 10000),
  status        public.task_status   not null default 'todo',
  priority      public.task_priority not null default 'medium',
  start_date    date,
  due_date      date,
  reviewer_id   uuid references public.profiles (id) on delete set null,
  labels        text[] not null default '{}' check (cardinality(labels) <= 10),
  created_by    uuid references public.profiles (id) on delete set null default auth.uid(),
  completed_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (start_date is null or due_date is null or start_date <= due_date)
);

create index tasks_project_idx  on public.tasks (project_id);
create index tasks_status_idx   on public.tasks (status);
create index tasks_due_idx      on public.tasks (due_date);
create index tasks_reviewer_idx on public.tasks (reviewer_id);

create table public.task_assignees (
  task_id    uuid not null references public.tasks (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (task_id, user_id)
);
create index task_assignees_user_idx on public.task_assignees (user_id);

create table public.checklist_items (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks (id) on delete cascade,
  title      text not null check (char_length(btrim(title)) between 1 and 200),
  done       boolean not null default false,
  position   integer not null default 0,
  created_at timestamptz not null default now()
);
create index checklist_task_idx on public.checklist_items (task_id);

create table public.comments (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks (id) on delete cascade,
  author_id  uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  body       text not null check (char_length(btrim(body)) between 1 and 4000),
  kind       text not null default 'comment'
             check (kind in ('comment', 'review_feedback', 'review_approved')),
  created_at timestamptz not null default now()
);
create index comments_task_idx on public.comments (task_id, created_at);

create table public.activity (
  id         bigint generated always as identity primary key,
  task_id    uuid not null references public.tasks (id) on delete cascade,
  actor_id   uuid references public.profiles (id) on delete set null,
  action     text not null,
  detail     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index activity_task_idx on public.activity (task_id, created_at);

-- ---------- Triggers: updated_at, review rules, activity log ---------
create trigger tasks_set_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

create function public.tasks_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  privileged boolean;
begin
  if new.status is distinct from old.status then
    privileged := public.is_admin() or (old.reviewer_id is not null and caller = old.reviewer_id);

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

create trigger tasks_guard_trg
  before update on public.tasks
  for each row execute function public.tasks_guard();

create function public.log_activity(p_task uuid, p_action text, p_detail jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.activity (task_id, actor_id, action, detail)
  values (p_task, auth.uid(), p_action, coalesce(p_detail, '{}'::jsonb));
$$;
revoke all on function public.log_activity(uuid, text, jsonb) from public, anon, authenticated;

create function public.tasks_log_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.log_activity(new.id, 'created', jsonb_build_object('title', new.title));
  return new;
end;
$$;

create function public.tasks_log_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    perform public.log_activity(new.id, 'status', jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  if new.priority is distinct from old.priority then
    perform public.log_activity(new.id, 'priority', jsonb_build_object('from', old.priority, 'to', new.priority));
  end if;
  if new.due_date is distinct from old.due_date then
    perform public.log_activity(new.id, 'due_date', jsonb_build_object('from', old.due_date, 'to', new.due_date));
  end if;
  if new.start_date is distinct from old.start_date then
    perform public.log_activity(new.id, 'start_date', jsonb_build_object('from', old.start_date, 'to', new.start_date));
  end if;
  if new.reviewer_id is distinct from old.reviewer_id then
    perform public.log_activity(new.id, 'reviewer', jsonb_build_object('from', old.reviewer_id, 'to', new.reviewer_id));
  end if;
  if new.title is distinct from old.title then
    perform public.log_activity(new.id, 'title', jsonb_build_object('from', old.title, 'to', new.title));
  end if;
  if new.description is distinct from old.description then
    perform public.log_activity(new.id, 'description', '{}'::jsonb);
  end if;
  if new.labels is distinct from old.labels then
    perform public.log_activity(new.id, 'labels', jsonb_build_object('to', to_jsonb(new.labels)));
  end if;
  if new.project_id is distinct from old.project_id then
    perform public.log_activity(new.id, 'project', jsonb_build_object('to', new.project_id));
  end if;
  return new;
end;
$$;

create trigger tasks_log_insert_trg after insert on public.tasks
  for each row execute function public.tasks_log_insert();
create trigger tasks_log_update_trg after update on public.tasks
  for each row execute function public.tasks_log_update();

create function public.assignees_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.log_activity(new.task_id, 'assigned', jsonb_build_object('user', new.user_id));
    return new;
  end if;
  -- Skip the log when the whole task is being deleted (the task row is already gone).
  if exists (select 1 from public.tasks t where t.id = old.task_id) then
    perform public.log_activity(old.task_id, 'unassigned', jsonb_build_object('user', old.user_id));
  end if;
  return old;
end;
$$;

create trigger assignees_log_ins after insert on public.task_assignees
  for each row execute function public.assignees_log();
create trigger assignees_log_del after delete on public.task_assignees
  for each row execute function public.assignees_log();

create function public.comments_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'review_approved' then
    perform public.log_activity(new.task_id, 'review_approved', '{}'::jsonb);
  elsif new.kind = 'review_feedback' then
    perform public.log_activity(new.task_id, 'review_sent_back', '{}'::jsonb);
  else
    perform public.log_activity(new.task_id, 'commented', '{}'::jsonb);
  end if;
  return new;
end;
$$;

create trigger comments_log_trg after insert on public.comments
  for each row execute function public.comments_log();

-- ---------- Review action (approve / send back) ----------------------
create function public.review_task(p_task uuid, p_approve boolean, p_note text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks%rowtype;
  note text := btrim(coalesce(p_note, ''));
begin
  if not public.is_active_member() then
    raise exception 'not admin' using errcode = '42501';
  end if;

  select * into t from public.tasks where id = p_task for update;
  if not found then
    raise exception 'Task not found.' using errcode = 'P0002';
  end if;
  if t.status <> 'in_review' then
    raise exception 'This task is not waiting for review.';
  end if;
  if not (auth.uid() = t.reviewer_id or public.is_admin()) then
    raise exception 'Only the reviewer can approve or send back this task.' using errcode = '42501';
  end if;
  if not p_approve and note = '' then
    raise exception 'Add a comment explaining what needs to change.';
  end if;

  update public.tasks
  set status = case when p_approve then 'done'::public.task_status else 'in_progress'::public.task_status end
  where id = p_task;

  insert into public.comments (task_id, author_id, body, kind)
  values (
    p_task,
    auth.uid(),
    case when note = '' then 'Approved' else left(note, 4000) end,
    case when p_approve then 'review_approved' else 'review_feedback' end
  );
end;
$$;

revoke all on function public.review_task(uuid, boolean, text) from public, anon;
grant execute on function public.review_task(uuid, boolean, text) to authenticated;

-- ---------- Privileges + Row Level Security --------------------------
alter table public.projects        enable row level security;
alter table public.tasks           enable row level security;
alter table public.task_assignees  enable row level security;
alter table public.checklist_items enable row level security;
alter table public.comments        enable row level security;
alter table public.activity        enable row level security;

revoke all on public.projects, public.tasks, public.task_assignees,
              public.checklist_items, public.comments, public.activity
  from anon, authenticated;

grant select on public.projects, public.tasks, public.task_assignees,
                public.checklist_items, public.comments, public.activity
  to authenticated;

grant insert (name, color)                  on public.projects to authenticated;
grant update (name, color, archived)        on public.projects to authenticated;
grant delete                                on public.projects to authenticated;

grant insert (project_id, title, description, priority, start_date, due_date, reviewer_id, labels)
  on public.tasks to authenticated;
grant update (project_id, title, description, status, priority, start_date, due_date, reviewer_id, labels)
  on public.tasks to authenticated;
grant delete on public.tasks to authenticated;

grant insert, delete on public.task_assignees to authenticated;

grant insert (task_id, title, position)     on public.checklist_items to authenticated;
grant update (title, done, position)        on public.checklist_items to authenticated;
grant delete                                on public.checklist_items to authenticated;

grant insert (task_id, body)                on public.comments to authenticated;
grant delete                                on public.comments to authenticated;

-- projects
create policy projects_select on public.projects for select to authenticated
  using (public.is_active_member());
create policy projects_insert on public.projects for insert to authenticated
  with check (public.is_active_member());
create policy projects_update on public.projects for update to authenticated
  using (public.is_active_member()) with check (public.is_active_member());
create policy projects_delete on public.projects for delete to authenticated
  using (public.is_admin() or (public.is_active_member() and created_by = auth.uid()));

-- tasks
create policy tasks_select on public.tasks for select to authenticated
  using (public.is_active_member());
create policy tasks_insert on public.tasks for insert to authenticated
  with check (public.is_active_member());
create policy tasks_update on public.tasks for update to authenticated
  using (public.is_active_member()) with check (public.is_active_member());
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.is_admin() or (public.is_active_member() and created_by = auth.uid()));

-- assignees (the assignee must be an active member)
create policy assignees_select on public.task_assignees for select to authenticated
  using (public.is_active_member());
create policy assignees_insert on public.task_assignees for insert to authenticated
  with check (
    public.is_active_member()
    and exists (select 1 from public.profiles p where p.id = user_id and p.is_active)
  );
create policy assignees_delete on public.task_assignees for delete to authenticated
  using (public.is_active_member());

-- checklist
create policy checklist_select on public.checklist_items for select to authenticated
  using (public.is_active_member());
create policy checklist_insert on public.checklist_items for insert to authenticated
  with check (public.is_active_member());
create policy checklist_update on public.checklist_items for update to authenticated
  using (public.is_active_member()) with check (public.is_active_member());
create policy checklist_delete on public.checklist_items for delete to authenticated
  using (public.is_active_member());

-- comments (author is always the caller; plain comments only — review comments come from review_task)
create policy comments_select on public.comments for select to authenticated
  using (public.is_active_member());
create policy comments_insert on public.comments for insert to authenticated
  with check (public.is_active_member() and author_id = auth.uid());
create policy comments_delete on public.comments for delete to authenticated
  using (public.is_active_member() and (author_id = auth.uid() or public.is_admin()));

-- activity is read-only for everyone (written by triggers only)
create policy activity_select on public.activity for select to authenticated
  using (public.is_active_member());
