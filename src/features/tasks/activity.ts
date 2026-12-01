import { formatDay } from '@/lib/dates';

import { PRIORITY_LABEL, STATUS_LABEL, type ActivityEntry, type TaskPriority, type TaskStatus } from './types';

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** Turns a row of the activity log into a sentence such as "Mia moved it from To Do to In Progress". */
export function describeActivity(
  entry: Pick<ActivityEntry, 'action' | 'detail' | 'actor_id'>,
  nameOf: (id: string | null | undefined) => string,
  today?: string,
): string {
  const who = entry.actor_id ? nameOf(entry.actor_id) || 'Someone' : 'Someone';
  const d = entry.detail ?? {};
  const status = (v: unknown) => STATUS_LABEL[v as TaskStatus] ?? String(v ?? '');
  const priority = (v: unknown) => PRIORITY_LABEL[v as TaskPriority] ?? String(v ?? '');
  const day = (v: unknown) => formatDay(str(v), today);

  switch (entry.action) {
    case 'created':
      return `${who} created this task`;
    case 'status':
      return `${who} moved it from ${status(d.from)} to ${status(d.to)}`;
    case 'priority':
      return `${who} changed the priority from ${priority(d.from)} to ${priority(d.to)}`;
    case 'due_date':
      return d.to ? `${who} set the due date to ${day(d.to)}` : `${who} removed the due date`;
    case 'start_date':
      return d.to ? `${who} set the start date to ${day(d.to)}` : `${who} removed the start date`;
    case 'reviewer':
      return d.to ? `${who} set the reviewer to ${nameOf(str(d.to))}` : `${who} removed the reviewer`;
    case 'title':
      return `${who} renamed the task`;
    case 'description':
      return `${who} edited the description`;
    case 'labels':
      return `${who} updated the labels`;
    case 'project':
      return `${who} moved the task to another project`;
    case 'assigned':
      return `${who} assigned ${nameOf(str(d.user))}`;
    case 'unassigned':
      return `${who} removed ${nameOf(str(d.user))} from the task`;
    case 'commented':
      return `${who} added a comment`;
    case 'review_approved':
      return `${who} approved the review`;
    case 'review_sent_back':
      return `${who} sent the task back for changes`;
    case 'attachment_added':
      return `${who} attached ${str(d.name) ?? 'a file'}`;
    case 'attachment_removed':
      return `${who} removed ${str(d.name) ?? 'a file'}`;
    case 'reopen_requested':
      return `${who} asked an admin to reopen this task`;
    case 'reopen_approved':
      return `${who} approved the reopen request and reopened the task`;
    case 'reopen_denied':
      return `${who} denied the reopen request`;
    default:
      return `${who} updated the task`;
  }
}
