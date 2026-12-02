/**
 * Tests the SQL migrations (invite-only sign-up, roles, Row Level Security) against
 * a real in-memory Postgres (PGlite). Supabase's `auth` schema and roles are mocked
 * the same way Supabase provides them.
 *
 * Run: npm run test:db
 */
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const db = new PGlite();

let passed = 0;
let failed = 0;
const failures = [];

async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok   ${name}`);
  } catch (e) {
    failed += 1;
    failures.push(name);
    console.log(`  FAIL ${name}\n       ${e.message}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg ?? 'assertion failed');
}

/** Run SQL as a given Supabase-style actor. */
async function as(actor, fn) {
  await db.exec('reset role');
  if (actor === 'anon') {
    await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);
    await db.exec('set role anon');
  } else if (actor) {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [actor]);
    await db.exec('set role authenticated');
  } else {
    await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);
  }
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
  }
}

async function rejects(promise, pattern) {
  try {
    await promise;
  } catch (e) {
    if (pattern && !pattern.test(e.message)) {
      throw new Error(`rejected with unexpected message: ${e.message}`);
    }
    return;
  }
  throw new Error('expected the statement to be rejected, but it succeeded');
}

// ---------- Mock the parts of Supabase the migration depends on ----------
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb not null default '{}'::jsonb,
    banned_until timestamptz
  );
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  -- Supabase grants everything on new public objects to its API roles by default;
  -- the migration must tighten this, so reproduce the default before running it.
  create schema storage;
  create table storage.buckets (
    id text primary key, name text, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text,
    owner uuid default auth.uid()
  );
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select string_to_array(name, '/') $$;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
`);

const migrationsDir = process.env.MIGRATIONS_DIR ?? join(root, 'supabase', 'migrations');
for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
  await db.exec(readFileSync(join(migrationsDir, file), 'utf8'));
  console.log(`applied ${file}`);
}

const signUp = (email, name) =>
  db.query(
    `insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id`,
    [email, JSON.stringify(name ? { full_name: name } : {})],
  );

console.log('\nInvite-only sign-up');

await check('sign-up without an invite is rejected', async () => {
  await rejects(signUp('stranger@example.com', 'Stranger'), /not_invited/);
  const { rows } = await db.query(`select count(*)::int as n from auth.users`);
  assert(rows[0].n === 0, 'user row must be rolled back');
});

await db.exec(`insert into public.invites (email, role) values ('  Owner@Example.com ', 'admin')`);

await check('invite email is trimmed and lower-cased', async () => {
  const { rows } = await db.query(`select email from public.invites`);
  assert(rows[0].email === 'owner@example.com', rows[0].email);
});

let adminId;
await check('invited sign-up (different letter case) creates an admin profile', async () => {
  const { rows } = await signUp('OWNER@example.com', '  Olivia Owner ');
  adminId = rows[0].id;
  const p = (await db.query(`select * from public.profiles where id = $1`, [adminId])).rows[0];
  assert(p, 'profile missing');
  assert(p.role === 'admin', `role was ${p.role}`);
  assert(p.full_name === 'Olivia Owner', `name was "${p.full_name}"`);
  assert(p.email === 'owner@example.com', p.email);
  assert(p.is_active === true, 'should be active');
});

await check('invite is marked accepted', async () => {
  const { rows } = await db.query(`select accepted_at from public.invites`);
  assert(rows[0].accepted_at !== null, 'accepted_at not set');
});

await check('name falls back to the email prefix when none is given', async () => {
  await db.exec(`insert into public.invites (email) values ('fallback@example.com')`);
  const { rows } = await signUp('fallback@example.com', null);
  const p = (await db.query(`select full_name, role from public.profiles where id = $1`, [rows[0].id])).rows[0];
  assert(p.full_name === 'fallback' && p.role === 'member', JSON.stringify(p));
});

console.log('\nAdmin invites (RLS)');

await check('duplicate invites for the same email (any case) are rejected', async () => {
  await as(adminId, () =>
    rejects(db.exec(`insert into public.invites (email) values ('OWNER@example.com')`), /duplicate|unique/i),
  );
});

await check('admin can create an invite; invited_by is filled in automatically', async () => {
  await as(adminId, () => db.exec(`insert into public.invites (email, role) values ('mia@example.com', 'member')`));
  const { rows } = await db.query(`select invited_by from public.invites where email = 'mia@example.com'`);
  assert(rows[0].invited_by === adminId, 'invited_by should be the admin');
});

await check('admin cannot forge invited_by or accepted_at', async () => {
  await as(adminId, () =>
    rejects(
      db.exec(`insert into public.invites (email, accepted_at) values ('x@example.com', now())`),
      /permission denied/i,
    ),
  );
  await as(adminId, () =>
    rejects(
      db.exec(`insert into public.invites (email, invited_by) values ('y@example.com', gen_random_uuid())`),
      /permission denied/i,
    ),
  );
});

let miaId;
await check('invited member signs up with the member role', async () => {
  const { rows } = await signUp('mia@example.com', 'Mia Member');
  miaId = rows[0].id;
  const p = (await db.query(`select role from public.profiles where id = $1`, [miaId])).rows[0];
  assert(p.role === 'member', p.role);
});

await check('member cannot read, create or delete invites', async () => {
  await as(miaId, async () => {
    const { rows } = await db.query(`select * from public.invites`);
    assert(rows.length === 0, `member saw ${rows.length} invites`);
    await rejects(db.exec(`insert into public.invites (email) values ('z@example.com')`), /row-level security|permission/i);
    const del = await db.query(`delete from public.invites returning id`);
    assert(del.rows.length === 0, 'member deleted invites');
  });
});

await check('admin can see invites and cancel a pending one, but not an accepted one', async () => {
  await db.exec(`insert into public.invites (email) values ('pending@example.com')`);
  await as(adminId, async () => {
    const all = await db.query(`select email, accepted_at from public.invites`);
    assert(all.rows.length >= 4, `admin saw ${all.rows.length}`);
    const del = await db.query(`delete from public.invites where email = 'pending@example.com' returning id`);
    assert(del.rows.length === 1, 'pending invite should be deletable');
    const delAccepted = await db.query(`delete from public.invites where email = 'mia@example.com' returning id`);
    assert(delAccepted.rows.length === 0, 'accepted invite must not be deletable');
  });
});

console.log('\nProfiles (RLS + column privileges)');

await check('anonymous visitors cannot read profiles or invites', async () => {
  await as('anon', async () => {
    await rejects(db.query(`select * from public.profiles`), /permission denied/i);
    await rejects(db.query(`select * from public.invites`), /permission denied/i);
  });
});

await check('members can see the whole team', async () => {
  await as(miaId, async () => {
    const { rows } = await db.query(`select id from public.profiles`);
    assert(rows.length === 3, `saw ${rows.length} profiles`);
  });
});

await check('member can update their own name', async () => {
  await as(miaId, async () => {
    const r = await db.query(`update public.profiles set full_name = 'Mia M.' where id = $1 returning full_name`, [miaId]);
    assert(r.rows[0]?.full_name === 'Mia M.', 'name not updated');
  });
});

await check('member cannot promote themselves or reactivate themselves', async () => {
  await as(miaId, async () => {
    await rejects(db.query(`update public.profiles set role = 'admin' where id = $1`, [miaId]), /permission denied/i);
    await rejects(db.query(`update public.profiles set is_active = true where id = $1`, [miaId]), /permission denied/i);
    await rejects(db.query(`update public.profiles set email = 'evil@example.com' where id = $1`, [miaId]), /permission denied/i);
  });
});

await check("member cannot edit someone else's profile", async () => {
  await as(miaId, async () => {
    const r = await db.query(`update public.profiles set full_name = 'Hacked' where id = $1 returning id`, [adminId]);
    assert(r.rows.length === 0, 'updated another user');
  });
});

await check('nobody can insert or delete profiles directly', async () => {
  await as(adminId, async () => {
    await rejects(
      db.query(`insert into public.profiles (id, email) values (gen_random_uuid(), 'a@b.co')`),
      /permission denied/i,
    );
    await rejects(db.query(`delete from public.profiles where id = $1`, [miaId]), /permission denied/i);
  });
});

console.log('\nAdmin functions');

await check('members cannot call admin functions', async () => {
  await as(miaId, async () => {
    await rejects(db.query(`select public.admin_set_role($1, 'admin')`, [adminId]), /not admin/i);
    await rejects(db.query(`select public.admin_set_member_access($1, false)`, [adminId]), /not admin/i);
  });
});

await check('anonymous visitors cannot call admin functions', async () => {
  await as('anon', () =>
    rejects(db.query(`select public.admin_set_role($1, 'admin')`, [miaId]), /permission denied/i),
  );
});

await check('admin cannot change their own role or access', async () => {
  await as(adminId, async () => {
    await rejects(db.query(`select public.admin_set_role($1, 'member')`, [adminId]), /own role/i);
    await rejects(db.query(`select public.admin_set_member_access($1, false)`, [adminId]), /own access/i);
  });
});

await check('admin can promote and demote another member', async () => {
  await as(adminId, async () => {
    await db.query(`select public.admin_set_role($1, 'admin')`, [miaId]);
  });
  let r = await db.query(`select role from public.profiles where id = $1`, [miaId]);
  assert(r.rows[0].role === 'admin', 'not promoted');
  await as(adminId, () => db.query(`select public.admin_set_role($1, 'member')`, [miaId]));
  r = await db.query(`select role from public.profiles where id = $1`, [miaId]);
  assert(r.rows[0].role === 'member', 'not demoted');
});

await check('admin function reports unknown users', async () => {
  await as(adminId, () =>
    rejects(db.query(`select public.admin_set_role(gen_random_uuid(), 'member')`), /not found/i),
  );
});

await check('removing access deactivates, bans sign-in and hides the team', async () => {
  await as(adminId, () => db.query(`select public.admin_set_member_access($1, false)`, [miaId]));
  const p = (await db.query(`select is_active from public.profiles where id = $1`, [miaId])).rows[0];
  assert(p.is_active === false, 'still active');
  const u = (await db.query(`select banned_until > now() as banned from auth.users where id = $1`, [miaId])).rows[0];
  assert(u.banned === true, 'not banned');

  await as(miaId, async () => {
    const own = await db.query(`select id, is_active from public.profiles`);
    assert(own.rows.length === 1 && own.rows[0].id === miaId, `removed user saw ${own.rows.length} profiles`);
    assert(own.rows[0].is_active === false, 'removed user should see is_active=false');
    const upd = await db.query(`update public.profiles set full_name = 'still here' where id = $1 returning id`, [miaId]);
    assert(upd.rows.length === 0, 'removed user could still edit their profile');
    await rejects(db.query(`select public.admin_set_role($1, 'admin')`, [miaId]), /not admin/i);
  });
});

await check('a removed ADMIN loses admin powers immediately', async () => {
  await as(adminId, () => db.query(`select public.admin_set_role($1, 'admin')`, [miaId]));
  // Mia is deactivated, so even as admin she must be locked out.
  await as(miaId, async () => {
    await rejects(db.exec(`insert into public.invites (email) values ('late@example.com')`), /row-level security/i);
  });
  await as(adminId, () => db.query(`select public.admin_set_role($1, 'member')`, [miaId]));
});

await check('reactivating restores access and clears the ban', async () => {
  await as(adminId, () => db.query(`select public.admin_set_member_access($1, true)`, [miaId]));
  const u = (await db.query(`select banned_until from auth.users where id = $1`, [miaId])).rows[0];
  assert(u.banned_until === null, 'ban not cleared');
  await as(miaId, async () => {
    const { rows } = await db.query(`select id from public.profiles`);
    assert(rows.length === 3, `saw ${rows.length}`);
  });
});

await check('helper functions are not callable by anonymous visitors', async () => {
  await as('anon', async () => {
    await rejects(db.query(`select public.is_admin()`), /permission denied/i);
    await rejects(db.query(`select public.handle_new_user()`), /permission denied/i);
  });
});


// =====================================================================
// Stage 2: projects, tasks, review flow, comments, activity
// =====================================================================
console.log('\nTasks: basics');

await db.exec(`insert into public.invites (email) values ('zed@example.com'), ('gone@example.com')`);
const zedId = (await signUp('zed@example.com', 'Zed Member')).rows[0].id;
const goneId = (await signUp('gone@example.com', 'Gone Member')).rows[0].id;
await as(adminId, () => db.query(`select public.admin_set_member_access($1, false)`, [goneId]));

let projectId;
let taskId;
const q = (sql, params) => db.query(sql, params);
const activityActions = async (id) =>
  (await q(`select action from public.activity where task_id = $1 order by id`, [id])).rows.map((r) => r.action);

await check('member creates a project and a task; creator is filled in; creation is logged', async () => {
  await as(miaId, async () => {
    projectId = (await q(`insert into public.projects (name, color) values ('Website', '#5B2A52') returning id`)).rows[0].id;
    const t = (await q(
      `insert into public.tasks (project_id, title, priority, due_date) values ($1, 'Write homepage', 'high', '2030-01-10') returning id, status, created_by`,
      [projectId],
    )).rows[0];
    taskId = t.id;
    assert(t.status === 'todo', `status ${t.status}`);
    assert(t.created_by === miaId, 'created_by');
  });
  assert((await activityActions(taskId)).join() === 'created', 'activity');
});

await check('status cannot be chosen at creation, and creator cannot be forged', async () => {
  await as(miaId, async () => {
    await rejects(q(`insert into public.tasks (project_id, title, status) values ($1, 'x', 'done')`, [projectId]), /permission denied/i);
    await rejects(q(`insert into public.tasks (project_id, title, created_by) values ($1, 'x', $2)`, [projectId, zedId]), /permission denied/i);
  });
});

await check('start date must not be after due date; empty titles are rejected', async () => {
  await as(miaId, async () => {
    await rejects(q(`insert into public.tasks (project_id, title, start_date, due_date) values ($1, 'x', '2030-02-02', '2030-02-01')`, [projectId]), /check/i);
    await rejects(q(`insert into public.tasks (project_id, title) values ($1, '   ')`, [projectId]), /check/i);
  });
});

await check('assigning logs activity; inactive people cannot be assigned', async () => {
  await as(miaId, async () => {
    await q(`insert into public.task_assignees (task_id, user_id) values ($1, $2)`, [taskId, zedId]);
    await rejects(q(`insert into public.task_assignees (task_id, user_id) values ($1, $2)`, [taskId, goneId]), /row-level security/i);
  });
  assert((await activityActions(taskId)).includes('assigned'), 'assigned not logged');
});

await check('edits are logged (priority, due date, title)', async () => {
  await as(zedId, () => q(`update public.tasks set priority = 'urgent', due_date = '2030-01-12', title = 'Write the homepage' where id = $1`, [taskId]));
  const a = await activityActions(taskId);
  for (const k of ['priority', 'due_date', 'title']) assert(a.includes(k), `${k} not logged`);
});

console.log('\nTasks: review flow');

await check('cannot send for review without a reviewer', async () => {
  await as(zedId, () => rejects(q(`update public.tasks set status = 'in_review' where id = $1`, [taskId]), /Set a reviewer/));
});

await check('assignee sends the task for review once a reviewer is set', async () => {
  await as(zedId, async () => {
    await q(`update public.tasks set reviewer_id = $2, status = 'in_review' where id = $1`, [taskId, miaId]);
  });
  const t = (await q(`select status from public.tasks where id = $1`, [taskId])).rows[0];
  assert(t.status === 'in_review', t.status);
});

await check('only the reviewer (or an admin) can approve, send back or pull a task out of review', async () => {
  await as(zedId, async () => {
    await rejects(q(`update public.tasks set status = 'done' where id = $1`, [taskId]), /Only the reviewer/);
    await rejects(q(`update public.tasks set status = 'in_progress' where id = $1`, [taskId]), /Only the reviewer/);
    await rejects(q(`select public.review_task($1, true, '')`, [taskId]), /Only the reviewer/);
  });
});

await check('sending back needs a comment, then moves to In Progress and records the feedback', async () => {
  await as(miaId, async () => {
    await rejects(q(`select public.review_task($1, false, '   ')`, [taskId]), /Add a comment/);
    await q(`select public.review_task($1, false, 'Please fix the hero image')`, [taskId]);
  });
  const t = (await q(`select status from public.tasks where id = $1`, [taskId])).rows[0];
  assert(t.status === 'in_progress', t.status);
  const c = (await q(`select kind, body, author_id from public.comments where task_id = $1`, [taskId])).rows[0];
  assert(c.kind === 'review_feedback' && c.body === 'Please fix the hero image' && c.author_id === miaId, JSON.stringify(c));
  assert((await activityActions(taskId)).includes('review_sent_back'), 'not logged');
});

await check('a task that is not in review cannot be reviewed', async () => {
  await as(miaId, () => rejects(q(`select public.review_task($1, true, '')`, [taskId]), /not waiting for review/));
});

await check('approving moves the task to Done, sets completed_at and logs it', async () => {
  await as(zedId, () => q(`update public.tasks set status = 'in_review' where id = $1`, [taskId]));
  await as(miaId, () => q(`select public.review_task($1, true, '')`, [taskId]));
  const t = (await q(`select status, completed_at from public.tasks where id = $1`, [taskId])).rows[0];
  assert(t.status === 'done' && t.completed_at !== null, JSON.stringify(t));
  const kinds = (await q(`select kind from public.comments where task_id = $1 order by created_at, id`, [taskId])).rows.map((r) => r.kind);
  assert(kinds.includes('review_approved'), kinds.join());
  assert((await activityActions(taskId)).includes('review_approved'), 'not logged');
});

await check('reopening a finished task (admin) clears completed_at', async () => {
  await as(adminId, () => q(`update public.tasks set status = 'todo' where id = $1`, [taskId]));
  const t = (await q(`select completed_at from public.tasks where id = $1`, [taskId])).rows[0];
  assert(t.completed_at === null, 'completed_at should be cleared');
});

await check('a task with a reviewer cannot skip review; reviewer and admin can', async () => {
  await as(zedId, () => rejects(q(`update public.tasks set status = 'done' where id = $1`, [taskId]), /needs a review/));
  await as(adminId, () => q(`update public.tasks set status = 'done' where id = $1`, [taskId]));
  await as(adminId, () => q(`update public.tasks set status = 'todo' where id = $1`, [taskId]));
  await as(miaId, () => q(`update public.tasks set status = 'done' where id = $1`, [taskId]));
});

await check('a task without a reviewer can be finished by anyone', async () => {
  let id;
  await as(zedId, async () => {
    id = (await q(`insert into public.tasks (project_id, title) values ($1, 'Quick one') returning id`, [projectId])).rows[0].id;
    await q(`update public.tasks set status = 'done' where id = $1`, [id]);
  });
  assert((await q(`select status from public.tasks where id = $1`, [id])).rows[0].status === 'done');
});

await check('during review only reviewer / creator / admin may swap the reviewer', async () => {
  let id;
  await as(miaId, async () => {
    id = (await q(`insert into public.tasks (project_id, title, reviewer_id) values ($1, 'Needs eyes', $2) returning id`, [projectId, zedId])).rows[0].id;
    await q(`update public.tasks set status = 'in_review' where id = $1`, [id]);
  });
  await as(goneId, async () => {}); // (removed user does nothing; see below)
  await db.exec(`insert into public.invites (email) values ('third@example.com')`);
  const thirdId = (await signUp('third@example.com', 'Third')).rows[0].id;
  await as(thirdId, () => rejects(q(`update public.tasks set reviewer_id = $2 where id = $1`, [id, thirdId]), /Only the reviewer, the creator/));
  await as(miaId, () => q(`update public.tasks set reviewer_id = $2 where id = $1`, [id, thirdId])); // creator may
});

console.log('\nTasks: Done is locked, reopen requests');

await check('a member cannot move a Done task out of Done', async () => {
  // taskId is Done at this point
  assert((await q(`select status from public.tasks where id = $1`, [taskId])).rows[0].status === 'done');
  await as(zedId, () => rejects(q(`update public.tasks set status = 'in_progress' where id = $1`, [taskId]), /Ask an admin to reopen/));
  await as(miaId, () => rejects(q(`update public.tasks set status = 'todo' where id = $1`, [taskId]), /Ask an admin to reopen/));
});

await check('request_reopen needs a reason, a Done task, and works once', async () => {
  await as(zedId, async () => {
    await rejects(q(`select public.request_reopen($1, '   ')`, [taskId]), /why this task needs/);
    await q(`select public.request_reopen($1, 'Found a typo in the copy')`, [taskId]);
    await rejects(q(`select public.request_reopen($1, 'again')`, [taskId]), /already waiting/);
  });
  const r = (await q(`select status, requested_by, reason from public.reopen_requests where task_id = $1`, [taskId])).rows[0];
  assert(r.status === 'pending' && r.requested_by === zedId && r.reason === 'Found a typo in the copy', JSON.stringify(r));
  assert((await activityActions(taskId)).includes('reopen_requested'), 'not logged');
  let open;
  await as(zedId, async () => {
    open = (await q(`insert into public.tasks (project_id, title) values ($1, 'Still open') returning id`, [projectId])).rows[0].id;
    await rejects(q(`select public.request_reopen($1, 'why')`, [open]), /Only a finished task/);
  });
});

await check('requests cannot be written directly or forged', async () => {
  await as(zedId, async () => {
    await rejects(q(`insert into public.reopen_requests (task_id, reason, status) values ($1, 'x', 'approved')`, [taskId]), /permission denied/);
    await rejects(q(`update public.reopen_requests set status = 'approved'`), /permission denied/);
  });
});

await check('only an admin can decide; a member cannot approve their own request', async () => {
  const id = (await q(`select id from public.reopen_requests where task_id = $1 and status = 'pending'`, [taskId])).rows[0].id;
  await as(zedId, () => rejects(q(`select public.decide_reopen($1, true, '')`, [id]), /Only admins/));
  await as(miaId, () => rejects(q(`select public.decide_reopen($1, true, '')`, [id]), /Only admins/));
  assert((await q(`select status from public.tasks where id = $1`, [taskId])).rows[0].status === 'done');
});

await check('denying keeps the task Done and records the answer', async () => {
  const id = (await q(`select id from public.reopen_requests where task_id = $1 and status = 'pending'`, [taskId])).rows[0].id;
  await as(adminId, () => q(`select public.decide_reopen($1, false, 'Copy is final')`, [id]));
  const r = (await q(`select status, decided_by, decision_note from public.reopen_requests where id = $1`, [id])).rows[0];
  assert(r.status === 'denied' && r.decided_by === adminId && r.decision_note === 'Copy is final', JSON.stringify(r));
  assert((await q(`select status from public.tasks where id = $1`, [taskId])).rows[0].status === 'done');
  await as(adminId, () => rejects(q(`select public.decide_reopen($1, true, '')`, [id]), /already been answered/));
  assert((await activityActions(taskId)).includes('reopen_denied'), 'not logged');
});

await check('approving reopens the task to In Progress and clears completed_at', async () => {
  await as(miaId, () => q(`select public.request_reopen($1, 'Client changed their mind')`, [taskId]));
  const id = (await q(`select id from public.reopen_requests where task_id = $1 and status = 'pending'`, [taskId])).rows[0].id;
  await as(adminId, () => q(`select public.decide_reopen($1, true, 'ok')`, [id]));
  const t = (await q(`select status, completed_at from public.tasks where id = $1`, [taskId])).rows[0];
  assert(t.status === 'in_progress' && t.completed_at === null, JSON.stringify(t));
  assert((await q(`select status from public.reopen_requests where id = $1`, [id])).rows[0].status === 'approved');
  assert((await activityActions(taskId)).includes('reopen_approved'), 'not logged');
});

await check('an admin reopening directly closes a waiting request', async () => {
  await as(adminId, () => q(`update public.tasks set status = 'done' where id = $1`, [taskId]));
  await as(zedId, () => q(`select public.request_reopen($1, 'One more thing')`, [taskId]));
  await as(adminId, () => q(`update public.tasks set status = 'todo' where id = $1`, [taskId]));
  const n = (await q(`select count(*)::int as n from public.reopen_requests where task_id = $1 and status = 'pending'`, [taskId])).rows[0].n;
  assert(n === 0, 'pending request should be closed');
});

await check('removed members cannot request or see requests', async () => {
  await as(goneId, async () => {
    await rejects(q(`select public.request_reopen($1, 'hi')`, [taskId]), /permission/);
    assert((await q(`select count(*)::int as n from public.reopen_requests`)).rows[0].n === 0, 'should see nothing');
  });
});

console.log('\nTasks: who assigned / who updated');

await check('assigned_by is always the caller, even if the app tries to set it', async () => {
  await as(zedId, async () => {
    await rejects(q(`insert into public.task_assignees (task_id, user_id, assigned_by) values ($1, $2, $3)`, [taskId, miaId, adminId]), /permission denied/);
    await q(`insert into public.task_assignees (task_id, user_id) values ($1, $2) on conflict do nothing`, [taskId, adminId]);
  });
  const r = (await q(`select assigned_by from public.task_assignees where task_id = $1 and user_id = $2`, [taskId, adminId])).rows[0];
  assert(r.assigned_by === zedId, JSON.stringify(r));
});

await check('updated_by and updated_at follow the last change (edits and comments)', async () => {
  await as(miaId, () => q(`update public.tasks set priority = 'low' where id = $1`, [taskId]));
  assert((await q(`select updated_by from public.tasks where id = $1`, [taskId])).rows[0].updated_by === miaId);
  const before = (await q(`select updated_at from public.tasks where id = $1`, [taskId])).rows[0].updated_at;
  await new Promise((r) => setTimeout(r, 15));
  await as(zedId, () => q(`insert into public.comments (task_id, body) values ($1, 'ping')`, [taskId]));
  const after = (await q(`select updated_at from public.tasks where id = $1`, [taskId])).rows[0].updated_at;
  assert(new Date(after) > new Date(before), 'a comment should bump updated_at');
});

console.log('\nAttachments');

let attId;
const objPath = () => `${taskId}/${crypto.randomUUID()}-spec.pdf`;

await check('the attachments bucket is private, capped at 10 MB and limited to images/documents', async () => {
  const b = (await q(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'attachments'`)).rows[0];
  assert(b.public === false && Number(b.file_size_limit) === 10485760, JSON.stringify(b));
  assert(b.allowed_mime_types.includes('application/pdf') && !b.allowed_mime_types.includes('application/x-msdownload'), 'mime list');
});

await check('a member uploads a file into a task folder and records it; uploader and history are right', async () => {
  const path = objPath();
  await as(zedId, async () => {
    await q(`insert into storage.objects (bucket_id, name) values ('attachments', $1)`, [path]);
    attId = (await q(
      `insert into public.attachments (task_id, file_name, mime_type, size_bytes, storage_path) values ($1, 'spec.pdf', 'application/pdf', 2048, $2) returning id`,
      [taskId, path],
    )).rows[0].id;
  });
  const r = (await q(`select uploaded_by from public.attachments where id = $1`, [attId])).rows[0];
  assert(r.uploaded_by === zedId, JSON.stringify(r));
  assert((await activityActions(taskId)).includes('attachment_added'), 'not logged');
});

await check('uploader cannot be forged, files over 10 MB and paths outside the task are rejected', async () => {
  await as(zedId, async () => {
    await rejects(q(`insert into public.attachments (task_id, file_name, mime_type, size_bytes, storage_path, uploaded_by) values ($1, 'a', 'text/plain', 1, $2, $3)`, [taskId, objPath(), adminId]), /permission denied/);
    await rejects(q(`insert into public.attachments (task_id, file_name, mime_type, size_bytes, storage_path) values ($1, 'big.pdf', 'application/pdf', 10485761, $2)`, [taskId, objPath()]), /check/);
    await rejects(q(`insert into public.attachments (task_id, file_name, mime_type, size_bytes, storage_path) values ($1, 'x.pdf', 'application/pdf', 5, 'other-folder/x.pdf')`, [taskId]), /check/);
  });
});

await check('uploads must go into a real task folder; strangers and removed members cannot read or upload', async () => {
  await as(zedId, () => rejects(q(`insert into storage.objects (bucket_id, name) values ('attachments', 'not-a-task/x.pdf')`), /row-level security/));
  await as('anon', async () => {
    await rejects(q(`select count(*) from public.attachments`), /permission denied/);
  });
  await as(goneId, async () => {
    assert((await q(`select count(*)::int as n from public.attachments`)).rows[0].n === 0, 'removed member sees files');
    assert((await q(`select count(*)::int as n from storage.objects`)).rows[0].n === 0, 'removed member sees objects');
    await rejects(q(`insert into storage.objects (bucket_id, name) values ('attachments', $1)`, [objPath()]), /row-level security/);
  });
});

await check('only the uploader or an admin can delete a file', async () => {
  const path = (await q(`select storage_path from public.attachments where id = $1`, [attId])).rows[0].storage_path;
  await as(miaId, async () => {
    const del = await q(`delete from public.attachments where id = $1 returning id`, [attId]);
    assert(del.rows.length === 0, 'another member deleted the row');
    const delObj = await q(`delete from storage.objects where name = $1 returning id`, [path]);
    assert(delObj.rows.length === 0, 'another member deleted the object');
  });
  await as(zedId, async () => {
    await q(`delete from storage.objects where name = $1`, [path]);
    const del = await q(`delete from public.attachments where id = $1 returning id`, [attId]);
    assert(del.rows.length === 1, 'uploader could not delete');
  });
  assert((await activityActions(taskId)).includes('attachment_removed'), 'not logged');
  // an admin can delete someone else's file
  const p2 = objPath();
  let id2;
  await as(zedId, async () => {
    await q(`insert into storage.objects (bucket_id, name) values ('attachments', $1)`, [p2]);
    id2 = (await q(`insert into public.attachments (task_id, file_name, mime_type, size_bytes, storage_path) values ($1, 'b.pdf', 'application/pdf', 5, $2) returning id`, [taskId, p2])).rows[0].id;
  });
  await as(adminId, async () => {
    assert((await q(`delete from storage.objects where name = $1 returning id`, [p2])).rows.length === 1, 'admin cannot delete object');
    assert((await q(`delete from public.attachments where id = $1 returning id`, [id2])).rows.length === 1, 'admin cannot delete row');
  });
});

console.log('\nNotifications');

const notes = async (uid) =>
  as(uid, async () => (await q(`select kind, title, body, task_id, read_at from public.notifications order by created_at, id`)).rows);

await check('assigning someone notifies them (never the person who did it)', async () => {
  let id;
  await as(zedId, async () => {
    id = (await q(`insert into public.tasks (project_id, title) values ($1, 'Ship the logo') returning id`, [projectId])).rows[0].id;
    await q(`insert into public.task_assignees (task_id, user_id) values ($1, $2), ($1, $3)`, [id, zedId, miaId]);
  });
  const mia = (await notes(miaId)).filter((n) => n.task_id === id);
  assert(mia.length === 1 && mia[0].kind === 'assigned' && /Zed Member assigned you: Ship the logo/.test(mia[0].body), JSON.stringify(mia));
  assert((await notes(zedId)).filter((n) => n.task_id === id).length === 0, 'actor was notified about own action');
  global.noteTask = id;
});

await check('sending for review notifies the reviewer; comments notify the others but not the author', async () => {
  const id = global.noteTask;
  await as(zedId, () => q(`update public.tasks set reviewer_id = $2 where id = $1`, [id, adminId]));
  await as(zedId, () => q(`update public.tasks set status = 'in_review' where id = $1`, [id]));
  const admin = (await notes(adminId)).filter((n) => n.task_id === id);
  assert(admin.some((n) => n.kind === 'review_requested'), JSON.stringify(admin));
  await as(miaId, () => q(`insert into public.comments (task_id, body) values ($1, 'Looks good so far')`, [id]));
  const zed = (await notes(zedId)).filter((n) => n.task_id === id && n.kind === 'comment');
  assert(zed.length === 1 && /Looks good so far/.test(zed[0].body), JSON.stringify(zed));
  assert((await notes(miaId)).filter((n) => n.kind === 'comment' && n.task_id === id).length === 0, 'author notified');
  await as(adminId, () => q(`select public.review_task($1, true, 'great')`, [id]));
  const zed2 = (await notes(zedId)).filter((n) => n.task_id === id).map((n) => n.kind);
  assert(zed2.includes('review_approved'), zed2.join());
});

await check('reopen requests notify admins; the answer notifies the requester', async () => {
  const id = global.noteTask;
  await as(miaId, () => q(`select public.request_reopen($1, 'Need a tweak')`, [id]));
  assert((await notes(adminId)).some((n) => n.kind === 'reopen_requested' && n.task_id === id), 'admin not told');
  const rid = (await q(`select id from public.reopen_requests where task_id = $1 and status = 'pending'`, [id])).rows[0].id;
  await as(adminId, () => q(`select public.decide_reopen($1, true, 'go ahead')`, [rid]));
  const mia = (await notes(miaId)).filter((n) => n.kind === 'reopen_approved' && n.task_id === id);
  assert(mia.length === 1 && /go ahead/.test(mia[0].body), JSON.stringify(mia));
});

await check('people only see, mark read and delete their own notifications; nobody can write them directly', async () => {
  await as(zedId, async () => {
    await rejects(q(`insert into public.notifications (user_id, kind, title) values ($1, 'x', 'forged')`, [zedId]), /permission denied/);
    const seen = (await q(`select count(*)::int as n from public.notifications where user_id <> $1`, [zedId])).rows[0].n;
    assert(seen === 0, 'saw someone else\'s notifications');
    await q(`update public.notifications set read_at = now() where user_id = $1`, [zedId]);
    await rejects(q(`update public.notifications set title = 'hacked'`), /permission denied/);
  });
  await as(miaId, async () => {
    const touched = (await q(`update public.notifications set read_at = now() where user_id = $1 returning id`, [zedId])).rows.length;
    assert(touched === 0, 'changed someone else\'s notification');
  });
  assert((await notes(zedId)).every((n) => n.read_at !== null), 'read_at not set');
});

await check('device tokens belong to the latest signed-in user and are private', async () => {
  const token = 'fcm-token-aaaaaaaaaaaaaaaaaaaaaaaa';
  await as(zedId, () => q(`select public.register_device($1, 'android')`, [token]));
  await as(miaId, () => q(`select public.register_device($1, 'android')`, [token]));
  const rows = (await q(`select user_id from public.device_tokens where token = $1`, [token])).rows;
  assert(rows.length === 1 && rows[0].user_id === miaId, JSON.stringify(rows));
  await as(zedId, async () => {
    assert((await q(`select count(*)::int as n from public.device_tokens`)).rows[0].n === 0, 'saw another user\'s token');
    await rejects(q(`insert into public.device_tokens (token, user_id) values ('fcm-token-bbbbbbbbbbbbbbbbbbbbbbbb', $1)`, [miaId]), /row-level security|permission denied/);
  });
  await as(goneId, () => rejects(q(`select public.register_device($1, 'android')`, ['fcm-token-cccccccccccccccccccccc']), /permission/));
});

await check('due-soon reminders are created once per task and day, for today and tomorrow only', async () => {
  let a, b, c;
  await as(zedId, async () => {
    a = (await q(`insert into public.tasks (project_id, title, due_date) values ($1, 'Due today task', '2031-03-10') returning id`, [projectId])).rows[0].id;
    b = (await q(`insert into public.tasks (project_id, title, due_date) values ($1, 'Due tomorrow task', '2031-03-11') returning id`, [projectId])).rows[0].id;
    c = (await q(`insert into public.tasks (project_id, title, due_date) values ($1, 'Far away task', '2031-03-20') returning id`, [projectId])).rows[0].id;
    for (const t of [a, b, c]) await q(`insert into public.task_assignees (task_id, user_id) values ($1, $2)`, [t, miaId]);
  });
  const first = (await q(`select public.notify_due_soon('2031-03-10') as n`)).rows[0].n;
  const again = (await q(`select public.notify_due_soon('2031-03-10') as n`)).rows[0].n;
  assert(first === 2 && again === 0, `first ${first}, again ${again}`);
  const kinds = (await notes(miaId)).filter((n) => n.kind === 'due_soon').map((n) => n.title).sort();
  assert(kinds.join() === 'Due today,Due tomorrow', kinds.join());
  await as(zedId, () => rejects(q(`select public.notify_due_soon('2031-03-10')`), /permission denied/));
});

console.log('\nSubtasks and the hidden default project');

await check('a task created without a project goes into a hidden "General" project (created once)', async () => {
  let a, b;
  await as(zedId, async () => {
    a = (await q(`insert into public.tasks (title) values ('No project chosen') returning id, project_id`)).rows[0];
    b = (await q(`insert into public.tasks (title) values ('Also no project') returning id, project_id`)).rows[0];
  });
  assert(a.project_id && a.project_id === b.project_id, 'same default project expected');
  const g = (await q(`select name from public.projects where id = $1`, [a.project_id])).rows[0];
  assert(g.name === 'General', JSON.stringify(g));
  assert((await q(`select count(*)::int as n from public.projects where name = 'General'`)).rows[0].n === 1, 'created more than once');
});

let mainId, subId;
await check('a subtask joins its parent project, is a full task, and cannot have subtasks of its own', async () => {
  await as(zedId, async () => {
    mainId = (await q(`insert into public.tasks (title) values ('Launch campaign') returning id`)).rows[0].id;
    // the app may send any project_id; the parent's project wins
    subId = (await q(`insert into public.tasks (title, parent_id, project_id) values ('Design banner', $1, $2) returning id`, [mainId, projectId])).rows[0].id;
    await q(`insert into public.task_assignees (task_id, user_id) values ($1, $2)`, [subId, miaId]);
    await rejects(q(`insert into public.tasks (title, parent_id) values ('Nested', $1)`, [subId]), /cannot have its own subtasks/);
    await rejects(q(`insert into public.tasks (title, parent_id) values ('Orphan', gen_random_uuid())`), /not found|violates foreign key/);
  });
  const r = (await q(`select t.project_id = p.project_id as same from public.tasks t join public.tasks p on p.id = t.parent_id where t.id = $1`, [subId])).rows[0];
  assert(r.same === true, 'subtask must share the parent project');
  const n = (await notes(miaId)).filter((x) => x.task_id === subId && x.kind === 'assigned');
  assert(n.length === 1, 'subtask assignee should be notified');
});

await check('parent_id cannot be changed afterwards', async () => {
  await as(zedId, async () => {
    await rejects(q(`update public.tasks set parent_id = null where id = $1`, [subId]), /permission denied/);
    await rejects(q(`update public.tasks set parent_id = $2 where id = $1`, [mainId, subId]), /permission denied/);
  });
});

await check('the main task cannot be Done while a subtask is open', async () => {
  await as(zedId, () => rejects(q(`update public.tasks set status = 'done' where id = $1`, [mainId]), /Finish all subtasks/));
  await as(zedId, () => q(`update public.tasks set status = 'done' where id = $1`, [subId]));
  await as(zedId, () => q(`update public.tasks set status = 'done' where id = $1`, [mainId]));
  assert((await q(`select status from public.tasks where id = $1`, [mainId])).rows[0].status === 'done');
});

await check('subtasks cannot be added to a Done task; deleting the main task deletes its subtasks', async () => {
  await as(zedId, () => rejects(q(`insert into public.tasks (title, parent_id) values ('Late', $1)`, [mainId]), /Reopen the task/));
  await as(adminId, () => q(`update public.tasks set status = 'todo' where id = $1`, [mainId]));
  await as(zedId, () => q(`delete from public.tasks where id = $1`, [mainId]));
  assert((await q(`select count(*)::int as n from public.tasks where id = $1`, [subId])).rows[0].n === 0, 'subtask should be deleted with its parent');
});

await check('earlier rules still hold (review needed, done lock)', async () => {
  let id;
  await as(zedId, async () => {
    id = (await q(`insert into public.tasks (title, reviewer_id) values ('Needs review', $1) returning id`, [adminId])).rows[0].id;
    await rejects(q(`update public.tasks set status = 'done' where id = $1`, [id]), /needs a review/);
  });
});

console.log('\nTasks: checklist, comments, deleting');

await check('checklist items can be added, ticked and removed', async () => {
  await as(miaId, async () => {
    const id = (await q(`insert into public.checklist_items (task_id, title, position) values ($1, 'Draft copy', 1) returning id`, [taskId])).rows[0].id;
    await q(`update public.checklist_items set done = true where id = $1`, [id]);
    assert((await q(`select done from public.checklist_items where id = $1`, [id])).rows[0].done === true);
    await q(`delete from public.checklist_items where id = $1`, [id]);
  });
});

await check('comments: author is forced to the caller, kind cannot be forged, no editing', async () => {
  await as(zedId, async () => {
    const c = (await q(`insert into public.comments (task_id, body) values ($1, 'Looks good') returning author_id, kind`, [taskId])).rows[0];
    assert(c.author_id === zedId && c.kind === 'comment', JSON.stringify(c));
    await rejects(q(`insert into public.comments (task_id, body, author_id) values ($1, 'fake', $2)`, [taskId, miaId]), /permission denied/i);
    await rejects(q(`insert into public.comments (task_id, body, kind) values ($1, 'fake', 'review_approved')`, [taskId]), /permission denied/i);
    await rejects(q(`update public.comments set body = 'edited' where author_id = $1`, [zedId]), /permission denied/i);
  });
});

await check('comments: you can delete your own, not others; admin can delete any', async () => {
  await as(zedId, async () => {
    const mine = await q(`delete from public.comments where author_id = $1 and kind = 'comment' returning id`, [zedId]);
    assert(mine.rows.length >= 1, 'could not delete own');
  });
  await as(miaId, async () => { await q(`insert into public.comments (task_id, body) values ($1, 'mia says hi')`, [taskId]); });
  await as(zedId, async () => {
    const other = await q(`delete from public.comments where author_id = $1 returning id`, [miaId]);
    assert(other.rows.length === 0, 'deleted someone else\'s comment');
  });
  await as(adminId, async () => {
    const adm = await q(`delete from public.comments where author_id = $1 and kind = 'comment' returning id`, [miaId]);
    assert(adm.rows.length >= 1, 'admin could not delete');
  });
});

await check('nobody can write to the activity log directly', async () => {
  await as(adminId, async () => {
    await rejects(q(`insert into public.activity (task_id, action) values ($1, 'forged')`, [taskId]), /permission denied/i);
    await rejects(q(`delete from public.activity`), /permission denied/i);
    await rejects(q(`select public.log_activity($1, 'forged')`, [taskId]), /permission denied/i);
  });
});

await check('only the creator or an admin can delete a task (assignees cascade without errors)', async () => {
  await as(zedId, async () => {
    const r = await q(`delete from public.tasks where id = $1 returning id`, [taskId]);
    assert(r.rows.length === 0, 'non-creator deleted a task');
  });
  await as(miaId, async () => {
    const r = await q(`delete from public.tasks where id = $1 returning id`, [taskId]);
    assert(r.rows.length === 1, 'creator could not delete');
  });
  assert((await q(`select count(*)::int as n from public.task_assignees where task_id = $1`, [taskId])).rows[0].n === 0, 'assignees remain');
});

await check('only the creator or an admin can delete a project', async () => {
  await as(zedId, async () => {
    const r = await q(`delete from public.projects where id = $1 returning id`, [projectId]);
    assert(r.rows.length === 0, 'non-creator deleted a project');
  });
  await as(adminId, async () => {
    const r = await q(`delete from public.projects where id = $1 returning id`, [projectId]);
    assert(r.rows.length === 1, 'admin could not delete a project');
  });
});

console.log('\nTasks: access control');

await check('anonymous visitors cannot read or write any task data', async () => {
  await as('anon', async () => {
    for (const t of ['projects', 'tasks', 'task_assignees', 'checklist_items', 'comments', 'activity']) {
      await rejects(q(`select * from public.${t}`), /permission denied/i);
    }
    await rejects(q(`select public.review_task(gen_random_uuid(), true, '')`), /permission denied/i);
  });
});

await check('a removed member sees nothing and can change nothing', async () => {
  let pid;
  await as(adminId, async () => {
    pid = (await q(`insert into public.projects (name) values ('Secret plans') returning id`)).rows[0].id;
    await q(`insert into public.tasks (project_id, title) values ($1, 'Hidden task')`, [pid]);
  });
  await as(goneId, async () => {
    for (const t of ['projects', 'tasks', 'activity']) {
      const r = await q(`select count(*)::int as n from public.${t}`);
      assert(r.rows[0].n === 0, `removed user saw ${r.rows[0].n} rows in ${t}`);
    }
    await rejects(q(`insert into public.projects (name) values ('nope')`), /row-level security/i);
    await rejects(q(`insert into public.tasks (project_id, title) values ($1, 'nope')`, [pid]), /row-level security/i);
    await rejects(q(`select public.review_task(gen_random_uuid(), true, '')`), /not admin|permission/i);
  });
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log(`Failed: ${failures.join('; ')}`);
  process.exit(1);
}
