-- =====================================================================
-- TaskNest — Migration 006: subtasks, and tasks without choosing a project.
-- Run once in Supabase -> SQL Editor AFTER 005.
--
--   * A task can have subtasks (one level). Each subtask is a full task: its own
--     assignee, reviewer, status, dates, comments and files.
--   * A task cannot be marked Done while any of its subtasks is still open.
--   * The app no longer asks for a project: new tasks go into a hidden
--     "General" project automatically (old data is untouched).
-- =====================================================================

alter table public.tasks
  add column parent_id uuid references public.tasks (id) on delete cascade;
create index tasks_parent_idx on public.tasks (parent_id) where parent_id is not null;

-- parent_id can be chosen when a task is created, and never changed afterwards.
grant insert (parent_id) on public.tasks to authenticated;

-- ---------- Hidden default project -------------------------------------
create function public.default_project_id()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  pid uuid;
begin
  select id into pid from public.projects where name = 'General' order by created_at limit 1;
  if pid is null then
    insert into public.projects (name, color) values ('General', '#323D25') returning id into pid;
  end if;
  return pid;
end;
$$;
revoke all on function public.default_project_id() from public, anon;
grant execute on function public.default_project_id() to authenticated;

alter table public.tasks alter column project_id set default public.default_project_id();

-- ---------- Subtask rules ---------------------------------------------
create function public.tasks_subtask_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  p public.tasks%rowtype;
begin
  if new.parent_id is not null then
    select * into p from public.tasks where id = new.parent_id;
    if not found then
      raise exception 'The main task was not found.';
    end if;
    if p.parent_id is not null then
      raise exception 'A subtask cannot have its own subtasks.';
    end if;
    if p.status = 'done' then
      raise exception 'Reopen the task before adding subtasks.';
    end if;
    new.project_id := p.project_id;
  end if;
  return new;
end;
$$;
create trigger tasks_subtask_guard_trg before insert on public.tasks
  for each row execute function public.tasks_subtask_guard();

-- Done needs every subtask finished (keeps all earlier rules from 003).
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

    if new.status = 'done'
       and exists (select 1 from public.tasks c where c.parent_id = old.id and c.status <> 'done') then
      raise exception 'Finish all subtasks before marking this task done.';
    end if;

    new.completed_at := case when new.status = 'done' then now() else null end;
  end if;

  if old.status = 'in_review' and new.status = 'in_review'
     and new.reviewer_id is distinct from old.reviewer_id
     and not (public.is_admin() or caller = old.reviewer_id or caller = old.created_by) then
    raise exception 'Only the reviewer, the creator or an admin can change the reviewer during review.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;
