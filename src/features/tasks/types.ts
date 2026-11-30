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
  assignee_ids: string[];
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
  'id,project_id,title,description,status,priority,start_date,due_date,reviewer_id,labels,created_by,completed_at,created_at,updated_at,task_assignees(user_id)';

type RawTask = Omit<Task, 'assignee_ids'> & { task_assignees?: { user_id: string }[] | null };

export function toTask(raw: RawTask): Task {
  const { task_assignees, ...rest } = raw;
  return { ...rest, assignee_ids: (task_assignees ?? []).map((a) => a.user_id) };
}
