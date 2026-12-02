import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { dataErrorMessage } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

import {
  TASK_COLUMNS,
  toTask,
  type ActivityEntry,
  type ChecklistItem,
  type Comment,
  type Project,
  type ReopenRequest,
  type Task,
  type TaskPriority,
  type TaskStatus,
} from './types';

type DbError = { message: string; code?: string } | null;

function check(error: DbError): void {
  if (error) throw new Error(dataErrorMessage(error));
}

const PROJECTS = ['projects'] as const;
const TASKS = ['tasks'] as const;
const taskKey = (id: string) => ['task', id] as const;

function refreshTasks(qc: QueryClient, id?: string) {
  void qc.invalidateQueries({ queryKey: TASKS });
  if (id) void qc.invalidateQueries({ queryKey: taskKey(id) });
}

// ---------- Projects ---------------------------------------------------
export function useProjects() {
  return useQuery({
    queryKey: PROJECTS,
    queryFn: async () => {
      const { data, error } = await supabase.from('projects').select('*').order('created_at', { ascending: true });
      check(error);
      return (data ?? []) as Project[];
    },
  });
}

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { name: string; color: string }) => {
      const { data, error } = await supabase
        .from('projects')
        .insert({ name: input.name.trim(), color: input.color })
        .select('*')
        .single();
      check(error);
      return data as Project;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: PROJECTS }),
  });
}

export function useUpdateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; patch: Partial<Pick<Project, 'name' | 'color' | 'archived'>> }) => {
      const { error } = await supabase.from('projects').update(input.patch).eq('id', input.id);
      check(error);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: PROJECTS }),
  });
}

export function useDeleteProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from('projects').delete().eq('id', id).select('id');
      check(error);
      if (!data || data.length === 0) throw new Error('Only the person who created this project, or an admin, can delete it.');
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: PROJECTS });
      refreshTasks(qc);
    },
  });
}

// ---------- Tasks ------------------------------------------------------
export function useTasks() {
  return useQuery({
    queryKey: TASKS,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tasks')
        .select(TASK_COLUMNS)
        .order('created_at', { ascending: false })
        .limit(2000);
      check(error);
      return ((data ?? []) as unknown as Parameters<typeof toTask>[0][]).map(toTask);
    },
  });
}

export type TaskDetail = {
  task: Task;
  checklist: ChecklistItem[];
  comments: Comment[];
  activity: ActivityEntry[];
  reopenRequests: ReopenRequest[];
};

export function useTaskDetail(id: string | undefined) {
  return useQuery({
    queryKey: taskKey(id ?? 'none'),
    enabled: !!id,
    queryFn: async (): Promise<TaskDetail | null> => {
      const taskId = id as string;
      const [task, checklist, comments, activity, reopen] = await Promise.all([
        supabase.from('tasks').select(TASK_COLUMNS).eq('id', taskId).maybeSingle(),
        supabase.from('checklist_items').select('*').eq('task_id', taskId).order('position').order('created_at'),
        supabase.from('comments').select('*').eq('task_id', taskId).order('created_at', { ascending: true }),
        supabase.from('activity').select('*').eq('task_id', taskId).order('id', { ascending: false }).limit(100),
        supabase.from('reopen_requests').select('*').eq('task_id', taskId).order('created_at', { ascending: false }).limit(20),
      ]);
      check(task.error);
      check(checklist.error);
      check(comments.error);
      check(activity.error);
      check(reopen.error);
      if (!task.data) return null;
      return {
        task: toTask(task.data as unknown as Parameters<typeof toTask>[0]),
        checklist: (checklist.data ?? []) as ChecklistItem[],
        comments: (comments.data ?? []) as Comment[],
        activity: (activity.data ?? []) as ActivityEntry[],
        reopenRequests: (reopen.data ?? []) as ReopenRequest[],
      };
    },
  });
}

export type TaskInput = {
  parent_id?: string | null;
  title: string;
  description: string;
  priority: TaskPriority;
  start_date: string | null;
  due_date: string | null;
  reviewer_id: string | null;
  labels: string[];
  assignee_ids: string[];
};

export function useCreateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: TaskInput) => {
      const { assignee_ids, ...fields } = input;
      const { data, error } = await supabase
        .from('tasks')
        .insert({ ...fields, title: fields.title.trim() })
        .select('id')
        .single();
      check(error);
      const id = (data as { id: string }).id;
      if (assignee_ids.length) {
        const res = await supabase.from('task_assignees').insert(assignee_ids.map((user_id) => ({ task_id: id, user_id })));
        check(res.error);
      }
      return id;
    },
    onSuccess: () => refreshTasks(qc),
  });
}

export type TaskPatch = Partial<
  Pick<Task, 'title' | 'description' | 'priority' | 'start_date' | 'due_date' | 'reviewer_id' | 'labels' | 'project_id' | 'status'>
>;

export function useUpdateTask(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: TaskPatch) => {
      const { data, error } = await supabase.from('tasks').update(patch).eq('id', id).select('id');
      check(error);
      if (!data || data.length === 0) throw new Error('That task could not be updated. It may have been deleted.');
    },
    onSuccess: () => refreshTasks(qc, id),
  });
}

export function useSetAssignees(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { current: string[]; next: string[] }) => {
      const add = input.next.filter((u) => !input.current.includes(u));
      const remove = input.current.filter((u) => !input.next.includes(u));
      if (remove.length) {
        const res = await supabase.from('task_assignees').delete().eq('task_id', id).in('user_id', remove);
        check(res.error);
      }
      if (add.length) {
        const res = await supabase.from('task_assignees').insert(add.map((user_id) => ({ task_id: id, user_id })));
        check(res.error);
      }
    },
    onSuccess: () => refreshTasks(qc, id),
  });
}

/** Move a task to another status with an instant (optimistic) update on the board. */
export function useMoveTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; status: TaskStatus }) => {
      const { data, error } = await supabase.from('tasks').update({ status: input.status }).eq('id', input.id).select('id');
      check(error);
      if (!data || data.length === 0) throw new Error('That task could not be moved.');
    },
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: TASKS });
      const previous = qc.getQueryData<Task[]>(TASKS);
      qc.setQueryData<Task[]>(TASKS, (old) => old?.map((t) => (t.id === input.id ? { ...t, status: input.status } : t)));
      return { previous };
    },
    onError: (_e, _input, ctx) => {
      if (ctx?.previous) qc.setQueryData(TASKS, ctx.previous);
    },
    onSettled: (_d, _e, input) => refreshTasks(qc, input.id),
  });
}

export function useDeleteTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from('tasks').delete().eq('id', id).select('id');
      check(error);
      if (!data || data.length === 0) throw new Error('Only the person who created this task, or an admin, can delete it.');
    },
    onSuccess: () => refreshTasks(qc),
  });
}

// ---------- Checklist --------------------------------------------------
export function useChecklist(taskId: string) {
  const qc = useQueryClient();
  const done = () => void qc.invalidateQueries({ queryKey: taskKey(taskId) });
  const add = useMutation({
    mutationFn: async (input: { title: string; position: number }) => {
      const { error } = await supabase
        .from('checklist_items')
        .insert({ task_id: taskId, title: input.title.trim(), position: input.position });
      check(error);
    },
    onSuccess: done,
  });
  const toggle = useMutation({
    mutationFn: async (input: { id: string; done: boolean }) => {
      const { error } = await supabase.from('checklist_items').update({ done: input.done }).eq('id', input.id);
      check(error);
    },
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('checklist_items').delete().eq('id', id);
      check(error);
    },
    onSuccess: done,
  });
  return { add, toggle, remove };
}

// ---------- Comments and review ---------------------------------------
export function useAddComment(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: string) => {
      const { error } = await supabase.from('comments').insert({ task_id: taskId, body: body.trim() });
      check(error);
    },
    onSuccess: () => refreshTasks(qc, taskId),
  });
}

export function useDeleteComment(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from('comments').delete().eq('id', id).select('id');
      check(error);
      if (!data || data.length === 0) throw new Error('You can only delete your own comments.');
    },
    onSuccess: () => refreshTasks(qc, taskId),
  });
}

export function useReviewTask(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { approve: boolean; note: string }) => {
      const { error } = await supabase.rpc('review_task', {
        p_task: taskId,
        p_approve: input.approve,
        p_note: input.note.trim(),
      });
      check(error);
    },
    onSuccess: () => refreshTasks(qc, taskId),
  });
}

// ---------- Reopening finished tasks ------------------------------------
/** Pending reopen requests across all tasks (admins use this for their inbox). */
export function useReopenRequests() {
  return useQuery({
    queryKey: ['reopen-requests'] as const,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('reopen_requests')
        .select('*')
        .eq('status', 'pending')
        .order('created_at', { ascending: true });
      check(error);
      return (data ?? []) as ReopenRequest[];
    },
  });
}

export function useRequestReopen(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (reason: string) => {
      const { error } = await supabase.rpc('request_reopen', { p_task: taskId, p_reason: reason.trim() });
      check(error);
    },
    onSuccess: () => {
      refreshTasks(qc, taskId);
      void qc.invalidateQueries({ queryKey: ['reopen-requests'] });
    },
  });
}

export function useDecideReopen(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { requestId: string; approve: boolean; note: string }) => {
      const { error } = await supabase.rpc('decide_reopen', {
        p_request: input.requestId,
        p_approve: input.approve,
        p_note: input.note.trim(),
      });
      check(error);
    },
    onSuccess: () => {
      refreshTasks(qc, taskId);
      void qc.invalidateQueries({ queryKey: ['reopen-requests'] });
    },
  });
}
