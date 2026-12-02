import {
  activeFilterCount,
  buildExtras,
  assignersOf,
  assignmentsOf,
  allowedStatusMoves,
  dashboardCounts,
  DEFAULT_FILTERS,
  filterTasks,
  initials,
  isOverdue,
  sortTasks,
  tasksByDay,
  tasksByStatus,
  upcomingFor,
} from '@/features/tasks/logic';
import type { Task } from '@/features/tasks/types';

const TODAY = '2030-06-10';
const ME = 'me';
const OTHER = 'other';

let n = 0;
function task(p: Partial<Task>): Task {
  n += 1;
  return {
    id: `t${n}`,
    project_id: 'p1',
    title: `Task ${n}`,
    description: '',
    status: 'todo',
    priority: 'medium',
    start_date: null,
    due_date: null,
    reviewer_id: null,
    labels: [],
    created_by: OTHER,
    completed_at: null,
    created_at: `2030-06-0${(n % 9) + 1}T10:00:00Z`,
    updated_at: '2030-06-01T10:00:00Z',
    assignee_ids: [],
    assignments: [],
    updated_by: null,
    parent_id: null,
    ...p,
  };
}

const f = (over: Partial<typeof DEFAULT_FILTERS>) => ({ ...DEFAULT_FILTERS, ...over });

describe('isOverdue', () => {
  it('is overdue only when past due and not done', () => {
    expect(isOverdue({ due_date: '2030-06-09', status: 'todo' }, TODAY)).toBe(true);
    expect(isOverdue({ due_date: '2030-06-10', status: 'todo' }, TODAY)).toBe(false);
    expect(isOverdue({ due_date: '2030-06-01', status: 'done' }, TODAY)).toBe(false);
    expect(isOverdue({ due_date: null, status: 'todo' }, TODAY)).toBe(false);
  });
});

describe('filterTasks scopes', () => {
  const mine = task({ assignee_ids: [ME] });
  const mineDone = task({ assignee_ids: [ME], status: 'done', completed_at: '2030-06-09T08:00:00Z' });
  const theirs = task({ assignee_ids: [OTHER] });
  const iAssigned = task({ created_by: ME, assignee_ids: [OTHER] });
  const iCreatedForMyself = task({ created_by: ME, assignee_ids: [ME] });
  const waiting = task({ reviewer_id: ME, status: 'in_review', assignee_ids: [OTHER] });
  const reviewedDone = task({ reviewer_id: ME, status: 'done', assignee_ids: [OTHER] });
  const lateMine = task({ assignee_ids: [ME], due_date: '2030-06-01' });
  const lateIAssigned = task({ created_by: ME, assignee_ids: [OTHER], due_date: '2030-06-02' });
  const lateStranger = task({ created_by: OTHER, assignee_ids: [OTHER], due_date: '2030-06-02' });
  const all = [mine, mineDone, theirs, iAssigned, iCreatedForMyself, waiting, reviewedDone, lateMine, lateIAssigned, lateStranger];
  const ids = (ts: Task[]) => ts.map((t) => t.id).sort();

  it('"My tasks" shows my open tasks and hides done ones by default', () => {
    expect(ids(filterTasks(all, f({ scope: 'mine' }), ME, TODAY))).toEqual(
      ids([mine, iCreatedForMyself, lateMine]),
    );
    expect(ids(filterTasks(all, f({ scope: 'mine', hideDone: false }), ME, TODAY))).toContain(mineDone.id);
  });
  it('"Assigned by me" = created by me and handed to someone else', () => {
    expect(ids(filterTasks(all, f({ scope: 'created' }), ME, TODAY))).toEqual(ids([iAssigned, lateIAssigned]));
  });
  it('"To review" = waiting for my review only', () => {
    expect(ids(filterTasks(all, f({ scope: 'review' }), ME, TODAY))).toEqual(ids([waiting]));
  });
  it('"Overdue" covers tasks I own or created, not strangers\' tasks', () => {
    expect(ids(filterTasks(all, f({ scope: 'overdue' }), ME, TODAY))).toEqual(ids([lateMine, lateIAssigned]));
  });
  it('"All" hides done by default but shows them when asked via the status filter', () => {
    expect(filterTasks(all, f({ scope: 'all' }), ME, TODAY)).not.toContain(mineDone);
    expect(ids(filterTasks(all, f({ scope: 'all', statuses: ['done'] }), ME, TODAY))).toEqual(ids([mineDone, reviewedDone]));
  });
});

describe('filterTasks narrowing', () => {
  const a = task({ assignee_ids: [ME], priority: 'urgent', labels: ['design'], title: 'Logo Redesign', project_id: 'p1' });
  const b = task({ assignee_ids: [ME, OTHER], priority: 'low', labels: ['dev'], title: 'API', description: 'build the redesign API', project_id: 'p2', status: 'in_progress' });
  const all = [a, b];
  it('filters by status, priority, assignee, label and project', () => {
    expect(filterTasks(all, f({ scope: 'all', statuses: ['in_progress'] }), ME, TODAY)).toEqual([b]);
    expect(filterTasks(all, f({ scope: 'all', priorities: ['urgent'] }), ME, TODAY)).toEqual([a]);
    expect(filterTasks(all, f({ scope: 'all', assigneeId: OTHER }), ME, TODAY)).toEqual([b]);
    expect(filterTasks(all, f({ scope: 'all', label: 'design' }), ME, TODAY)).toEqual([a]);
    expect(filterTasks(all, f({ scope: 'all', projectId: 'p2' }), ME, TODAY)).toEqual([b]);
  });
  it('searches title, description and labels, ignoring case and spaces at the ends', () => {
    expect(filterTasks(all, f({ scope: 'all', search: '  REDESIGN ' }), ME, TODAY)).toEqual([a, b]);
    expect(filterTasks(all, f({ scope: 'all', search: 'dev' }), ME, TODAY)).toEqual([b]);
    expect(filterTasks(all, f({ scope: 'all', search: 'nothing here' }), ME, TODAY)).toEqual([]);
  });
  it('counts active narrowing filters for the badge', () => {
    expect(activeFilterCount(DEFAULT_FILTERS)).toBe(0);
    expect(activeFilterCount(f({ statuses: ['todo'], label: 'x', search: 'y' }))).toBe(3);
  });
});

describe('sorting and grouping', () => {
  it('sorts by due date, then priority; undated tasks go last', () => {
    const late = task({ due_date: '2030-06-01', priority: 'low' });
    const soonUrgent = task({ due_date: '2030-06-12', priority: 'urgent' });
    const soonLow = task({ due_date: '2030-06-12', priority: 'low' });
    const undated = task({ priority: 'urgent' });
    expect(sortTasks([undated, soonLow, soonUrgent, late]).map((t) => t.id)).toEqual([late.id, soonUrgent.id, soonLow.id, undated.id]);
  });
  it('groups by status and by due day', () => {
    const a = task({ status: 'todo', due_date: '2030-06-12' });
    const b = task({ status: 'in_review', due_date: '2030-06-12' });
    const c = task({ status: 'done' });
    const byStatus = tasksByStatus([a, b, c]);
    expect(byStatus.todo).toEqual([a]);
    expect(byStatus.in_review).toEqual([b]);
    expect(byStatus.done).toEqual([c]);
    expect(byStatus.in_progress).toEqual([]);
    expect(tasksByDay([a, b, c])['2030-06-12']).toHaveLength(2);
    expect(Object.keys(tasksByDay([c]))).toHaveLength(0);
  });
});

describe('dashboard', () => {
  it('counts my open, overdue, to-review, due this week and done this week', () => {
    const tasks = [
      task({ assignee_ids: [ME] }),
      task({ assignee_ids: [ME], due_date: '2030-06-08' }),
      task({ assignee_ids: [ME], due_date: '2030-06-15' }),
      task({ assignee_ids: [ME], due_date: '2030-06-30' }),
      task({ assignee_ids: [ME], status: 'done', completed_at: '2030-06-08T09:00:00Z' }),
      task({ assignee_ids: [ME], status: 'done', completed_at: '2030-05-01T09:00:00Z' }),
      task({ assignee_ids: [OTHER], reviewer_id: ME, status: 'in_review' }),
      task({ assignee_ids: [OTHER], due_date: '2030-06-01' }),
    ];
    expect(dashboardCounts(tasks, ME, TODAY)).toEqual({ myOpen: 4, overdue: 1, toReview: 1, dueThisWeek: 1, doneThisWeek: 1 });
  });
  it('lists my nearest deadlines', () => {
    const a = task({ assignee_ids: [ME], due_date: '2030-06-20' });
    const b = task({ assignee_ids: [ME], due_date: '2030-06-11' });
    const c = task({ assignee_ids: [OTHER], due_date: '2030-06-10' });
    const d = task({ assignee_ids: [ME] });
    expect(upcomingFor([a, b, c, d], ME, TODAY).map((t) => t.id)).toEqual([b.id, a.id]);
  });
});

describe('allowedStatusMoves mirrors the database rules', () => {
  it('needs a reviewer before offering In Review', () => {
    expect(allowedStatusMoves({ status: 'todo', reviewer_id: null }, ME, false)).toEqual(['in_progress', 'done']);
    expect(allowedStatusMoves({ status: 'todo', reviewer_id: OTHER }, ME, false)).toEqual(['in_progress', 'in_review']);
  });
  it('locks tasks in review for everybody except the reviewer and admins', () => {
    expect(allowedStatusMoves({ status: 'in_review', reviewer_id: OTHER }, ME, false)).toEqual([]);
    expect(allowedStatusMoves({ status: 'in_review', reviewer_id: ME }, ME, false)).toEqual(['todo', 'in_progress', 'done']);
    expect(allowedStatusMoves({ status: 'in_review', reviewer_id: OTHER }, ME, true)).toEqual(['todo', 'in_progress', 'done']);
  });
  it('lets the reviewer and admins finish a task without sending it through review', () => {
    expect(allowedStatusMoves({ status: 'in_progress', reviewer_id: ME }, ME, false)).toContain('done');
    expect(allowedStatusMoves({ status: 'in_progress', reviewer_id: OTHER }, ME, true)).toContain('done');
    expect(allowedStatusMoves({ status: 'in_progress', reviewer_id: OTHER }, ME, false)).not.toContain('done');
  });
});

describe('initials', () => {
  it('uses first and last name letters', () => {
    expect(initials('Namitha Hindusthan')).toBe('NH');
    expect(initials('  cher ')).toBe('C');
    expect(initials('')).toBe('?');
    expect(initials('Ana María de la Cruz')).toBe('AC');
  });
});

describe('who assigned', () => {
  const a = (user: string, by: string | null) => ({ user_id: user, assigned_by: by, assigned_at: '2030-06-01T10:00:00Z' });
  it('uses the recorded assigner and falls back to the creator for old rows', () => {
    const t = task({ created_by: 'boss', assignee_ids: ['x', 'y'], assignments: [a('x', ME), a('y', null)] });
    expect(assignmentsOf(t)).toEqual([{ user: 'x', by: ME }, { user: 'y', by: 'boss' }]);
    expect(assignersOf(t)).toEqual([ME, 'boss']);
    expect(assignersOf(task({ created_by: 'boss', assignee_ids: ['x'] }))).toEqual(['boss']);
  });
  it('"Assigned by me" counts tasks I handed to others, and the Assigned-by filter finds a person', () => {
    const mine = task({ created_by: OTHER, assignee_ids: [OTHER], assignments: [a(OTHER, ME)] });
    const selfOnly = task({ created_by: ME, assignee_ids: [ME], assignments: [a(ME, ME)] });
    const byOther = task({ created_by: OTHER, assignee_ids: [ME], assignments: [a(ME, OTHER)] });
    const all = [mine, selfOnly, byOther];
    expect(filterTasks(all, f({ scope: 'created' }), ME, TODAY)).toEqual([mine]);
    expect(filterTasks(all, f({ scope: 'all', assignedById: OTHER }), ME, TODAY)).toEqual([byOther]);
    expect(activeFilterCount(f({ assignedById: OTHER }))).toBe(1);
  });
});

describe('reopen requests and sorting', () => {
  it('the reopen scope shows only tasks with a pending request, even though they are done', () => {
    const waiting = task({ status: 'done' });
    const other = task({ status: 'done' });
    const out = filterTasks([waiting, other], f({ scope: 'reopen' }), ME, TODAY, { reopenTaskIds: new Set([waiting.id]) });
    expect(out).toEqual([waiting]);
    expect(filterTasks([waiting], f({ scope: 'reopen' }), ME, TODAY)).toEqual([]);
  });
  it('Done is locked: members get no moves, admins can reopen', () => {
    expect(allowedStatusMoves({ status: 'done', reviewer_id: null }, ME, false)).toEqual([]);
    expect(allowedStatusMoves({ status: 'done', reviewer_id: ME }, ME, false)).toEqual([]);
    expect(allowedStatusMoves({ status: 'done', reviewer_id: null }, ME, true)).toEqual(['todo', 'in_progress']);
    expect(allowedStatusMoves({ status: 'done', reviewer_id: 'r' }, ME, true)).toEqual(['todo', 'in_progress', 'in_review']);
  });
  it('sorts by recently updated and by newest', () => {
    const old = task({ updated_at: '2030-06-01T00:00:00Z', created_at: '2030-06-05T00:00:00Z' });
    const fresh = task({ updated_at: '2030-06-09T00:00:00Z', created_at: '2030-06-02T00:00:00Z' });
    expect(sortTasks([old, fresh], 'updated')).toEqual([fresh, old]);
    expect(sortTasks([old, fresh], 'newest')).toEqual([old, fresh]);
  });
});

describe('subtask extras', () => {
  it('counts subtask progress on the main task and names the main task on a subtask', () => {
    const main = task({ title: 'Launch campaign' });
    const s1 = task({ parent_id: main.id, status: 'done' });
    const s2 = task({ parent_id: main.id, status: 'todo' });
    const lone = task({});
    const extras = buildExtras([main, s1, s2, lone]);
    expect(extras(main)).toEqual({ parentTitle: undefined, progress: { done: 1, total: 2 } });
    expect(extras(s2)).toEqual({ parentTitle: 'Launch campaign', progress: undefined });
    expect(extras(lone)).toEqual({ parentTitle: undefined, progress: undefined });
  });
});
