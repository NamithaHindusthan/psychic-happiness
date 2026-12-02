import { todayISO } from '@/lib/dates';

import type { Task, TaskPriority, TaskStatus } from './types';

export const PRIORITY_RANK: Record<TaskPriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

export function isOverdue(task: Pick<Task, 'due_date' | 'status'>, today: string = todayISO()): boolean {
  return !!task.due_date && task.status !== 'done' && task.due_date < today;
}

export type Scope = 'mine' | 'created' | 'review' | 'overdue' | 'reopen' | 'all';

export const SCOPE_LABEL: Record<Scope, string> = {
  mine: 'My tasks',
  created: 'I assigned',
  review: 'To review',
  overdue: 'Overdue',
  reopen: 'Reopen requests',
  all: 'All',
};

export type SortBy = 'due' | 'updated' | 'newest';
export const SORT_LABEL: Record<SortBy, string> = {
  due: 'Due date',
  updated: 'Recently updated',
  newest: 'Newest first',
};

/** Who assigned whom. Older rows without a recorded assigner fall back to the task's creator. */
export function assignmentsOf(task: Task): { user: string; by: string | null }[] {
  if (task.assignments && task.assignments.length) {
    return task.assignments.map((a) => ({ user: a.user_id, by: a.assigned_by ?? task.created_by }));
  }
  return task.assignee_ids.map((user) => ({ user, by: task.created_by }));
}

/** The distinct people who handed this task to someone, in order. */
export function assignersOf(task: Task): string[] {
  const out: string[] = [];
  for (const a of assignmentsOf(task)) if (a.by && !out.includes(a.by)) out.push(a.by);
  return out;
}

export type Filters = {
  scope: Scope;
  search: string;
  statuses: TaskStatus[];
  priorities: TaskPriority[];
  assigneeId: string | null;
  assignedById: string | null;
  sort: SortBy;
  label: string | null;
  projectId: string | null;
  hideDone: boolean;
};

export const DEFAULT_FILTERS: Filters = {
  scope: 'mine',
  search: '',
  statuses: [],
  priorities: [],
  assigneeId: null,
  assignedById: null,
  sort: 'due',
  label: null,
  projectId: null,
  hideDone: true,
};

/** Number of narrowing filters on top of the scope (for the badge on the filter button). */
export function activeFilterCount(f: Filters): number {
  return (
    (f.statuses.length ? 1 : 0) +
    (f.priorities.length ? 1 : 0) +
    (f.assigneeId ? 1 : 0) +
    (f.assignedById ? 1 : 0) +
    (f.label ? 1 : 0) +
    (f.projectId ? 1 : 0) +
    (f.search.trim() ? 1 : 0)
  );
}

export type ScopeContext = { reopenTaskIds?: ReadonlySet<string> };

export function matchesScope(task: Task, scope: Scope, me: string, today: string, ctx: ScopeContext = {}): boolean {
  switch (scope) {
    case 'mine':
      return task.assignee_ids.includes(me);
    case 'created':
      // Tasks I handed to someone else.
      return assignmentsOf(task).some((a) => a.by === me && a.user !== me);
    case 'review':
      return task.reviewer_id === me && task.status === 'in_review';
    case 'overdue':
      return isOverdue(task, today) && (task.assignee_ids.includes(me) || task.created_by === me);
    case 'reopen':
      return !!ctx.reopenTaskIds?.has(task.id);
    case 'all':
      return true;
  }
}

export function filterTasks(
  tasks: Task[],
  f: Filters,
  me: string,
  today: string = todayISO(),
  ctx: ScopeContext = {},
): Task[] {
  const needle = f.search.trim().toLowerCase();
  return tasks.filter((t) => {
    if (!matchesScope(t, f.scope, me, today, ctx)) return false;
    // Scopes that are about finished work or reviews should not hide those tasks.
    if (f.hideDone && t.status === 'done' && f.scope !== 'all' && f.scope !== 'review' && f.scope !== 'reopen') return false;
    if (f.hideDone && t.status === 'done' && f.scope === 'all' && f.statuses.length === 0) return false;
    if (f.statuses.length && !f.statuses.includes(t.status)) return false;
    if (f.priorities.length && !f.priorities.includes(t.priority)) return false;
    if (f.assigneeId && !t.assignee_ids.includes(f.assigneeId)) return false;
    if (f.assignedById && !assignmentsOf(t).some((a) => a.by === f.assignedById)) return false;
    if (f.label && !t.labels.includes(f.label)) return false;
    if (f.projectId && t.project_id !== f.projectId) return false;
    if (needle) {
      const hay = `${t.title} ${t.description} ${t.labels.join(' ')}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
}

/** By due date (tasks without a date last), then priority, then newest; or by last change / creation. */
export function sortTasks(tasks: Task[], by: SortBy = 'due'): Task[] {
  return [...tasks].sort((a, b) => {
    if (by === 'updated') return a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : 0;
    if (by === 'newest') return a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0;
    const ad = a.due_date ?? '9999-12-31';
    const bd = b.due_date ?? '9999-12-31';
    if (ad !== bd) return ad < bd ? -1 : 1;
    const pr = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (pr !== 0) return pr;
    return a.created_at < b.created_at ? 1 : -1;
  });
}

export function allLabels(tasks: Task[]): string[] {
  const set = new Set<string>();
  tasks.forEach((t) => t.labels.forEach((l) => set.add(l)));
  return [...set].sort((a, b) => a.localeCompare(b));
}

export type DashboardCounts = {
  myOpen: number;
  overdue: number;
  toReview: number;
  dueThisWeek: number;
  doneThisWeek: number;
};

export function dashboardCounts(tasks: Task[], me: string, today: string = todayISO()): DashboardCounts {
  const weekEnd = addDaysISO(today, 7);
  const weekStart = addDaysISO(today, -7);
  let myOpen = 0;
  let overdue = 0;
  let toReview = 0;
  let dueThisWeek = 0;
  let doneThisWeek = 0;
  for (const t of tasks) {
    const mine = t.assignee_ids.includes(me);
    if (mine && t.status !== 'done') myOpen += 1;
    if (mine && isOverdue(t, today)) overdue += 1;
    if (t.reviewer_id === me && t.status === 'in_review') toReview += 1;
    if (mine && t.status !== 'done' && t.due_date && t.due_date >= today && t.due_date <= weekEnd) dueThisWeek += 1;
    if (mine && t.status === 'done' && t.completed_at && t.completed_at.slice(0, 10) >= weekStart) doneThisWeek += 1;
  }
  return { myOpen, overdue, toReview, dueThisWeek, doneThisWeek };
}

export function upcomingFor(tasks: Task[], me: string, today: string = todayISO(), limit = 6): Task[] {
  return sortTasks(tasks.filter((t) => t.assignee_ids.includes(me) && t.status !== 'done' && t.due_date)).slice(0, limit);
}

export function tasksByStatus(tasks: Task[]): Record<TaskStatus, Task[]> {
  const out: Record<TaskStatus, Task[]> = { todo: [], in_progress: [], in_review: [], done: [] };
  for (const t of sortTasks(tasks)) out[t.status].push(t);
  return out;
}

export function tasksByDay(tasks: Task[]): Record<string, Task[]> {
  const out: Record<string, Task[]> = {};
  for (const t of tasks) {
    if (!t.due_date) continue;
    (out[t.due_date] ??= []).push(t);
  }
  return out;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0]![0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]![0] ?? '') : '';
  return (first + last).toUpperCase();
}

/** Which transitions the UI offers, mirroring the database rules (the database is the real gatekeeper). */
export function allowedStatusMoves(
  task: Pick<Task, 'status' | 'reviewer_id'>,
  me: string,
  isAdmin: boolean,
): TaskStatus[] {
  // Done is locked: only an admin can reopen (members send a reopen request instead).
  if (task.status === 'done') {
    return isAdmin ? STATUS_ORDER.filter((s) => s !== 'done' && !(s === 'in_review' && !task.reviewer_id)) : [];
  }
  const privileged = isAdmin || (task.reviewer_id !== null && task.reviewer_id === me);
  return STATUS_ORDER.filter((s) => {
    if (s === task.status) return false;
    if (s === 'in_review' && !task.reviewer_id) return false;
    if (task.status === 'in_review' && !privileged) return false;
    if (s === 'done' && task.status !== 'in_review' && task.reviewer_id && !privileged) return false;
    return true;
  });
}

const STATUS_ORDER: TaskStatus[] = ['todo', 'in_progress', 'in_review', 'done'];

function addDaysISO(value: string, days: number): string {
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const dt = new Date(y, m - 1, d + days);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
}

export type TaskExtras = { parentTitle?: string; progress?: { done: number; total: number } };

/** For each task: the title of its main task (if it is a subtask) and its subtask progress (if it has any). */
export function buildExtras(tasks: Task[]): (t: Task) => TaskExtras {
  const titles = new Map(tasks.map((t) => [t.id, t.title] as const));
  const progress = new Map<string, { done: number; total: number }>();
  for (const t of tasks) {
    if (!t.parent_id) continue;
    const p = progress.get(t.parent_id) ?? { done: 0, total: 0 };
    p.total += 1;
    if (t.status === 'done') p.done += 1;
    progress.set(t.parent_id, p);
  }
  return (t) => ({
    parentTitle: t.parent_id ? titles.get(t.parent_id) : undefined,
    progress: progress.get(t.id),
  });
}
