export type TaskStatus = 'todo' | 'in_progress' | 'in_review' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export const STATUSES: TaskStatus[] = ['todo', 'in_progress', 'in_review', 'done'];
export const PRIORITIES: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];

export const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: 'To Do',
  in_progress: 'In Progress',
  in_review: 'In Review',
  done: 'Done',
};

export const PRIORITY_LABEL: Record<TaskPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export type Project = {
  id: string;
  name: string;
  color: string;
  archived: boolean;
  created_by: string | null;
  created_at: string;
};

export type Task = {
  id: string;
  project_id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  start_date: string | null;
  due_date: string | null;
  reviewer_id: string | null;
  labels: string[];
  created_by: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
  parent_id: string | null;
  assignee_ids: string[];
  /** Who assigned each person, and when (assigned_by is null for rows from before this was tracked). */
  assignments: Assignment[];
};

export type Assignment = { user_id: string; assigned_by: string | null; assigned_at: string };

export type ReopenStatus = 'pending' | 'approved' | 'denied';

export type ReopenRequest = {
  id: string;
  task_id: string;
  requested_by: string;
  reason: string;
  status: ReopenStatus;
  decided_by: string | null;
  decision_note: string;
  created_at: string;
  decided_at: string | null;
};

export type ChecklistItem = {
  id: string;
  task_id: string;
  title: string;
  done: boolean;
  position: number;
};

export type CommentKind = 'comment' | 'review_feedback' | 'review_approved';

export type Comment = {
  id: string;
  task_id: string;
  author_id: string;
  body: string;
  kind: CommentKind;
  created_at: string;
};

export type ActivityEntry = {
  id: number;
  task_id: string;
  actor_id: string | null;
  action: string;
  detail: Record<string, unknown>;
  created_at: string;
};

export const TASK_COLUMNS =
  'id,project_id,title,description,status,priority,start_date,due_date,reviewer_id,labels,created_by,completed_at,created_at,updated_at,updated_by,parent_id,task_assignees(user_id,assigned_by,created_at)';

type RawTask = Omit<Task, 'assignee_ids' | 'assignments'> & {
  task_assignees?: { user_id: string; assigned_by?: string | null; created_at?: string }[] | null;
};

export function toTask(raw: RawTask): Task {
  const { task_assignees, ...rest } = raw;
  const rows = task_assignees ?? [];
  return {
    ...rest,
    updated_by: rest.updated_by ?? null,
    parent_id: rest.parent_id ?? null,
    assignee_ids: rows.map((a) => a.user_id),
    assignments: rows.map((a) => ({
      user_id: a.user_id,
      assigned_by: a.assigned_by ?? null,
      assigned_at: a.created_at ?? rest.created_at,
    })),
  };
}
