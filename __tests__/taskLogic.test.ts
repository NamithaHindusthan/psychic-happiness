import {
  activeFilterCount,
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
