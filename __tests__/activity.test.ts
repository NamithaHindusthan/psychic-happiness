import { describeActivity } from '@/features/tasks/activity';

const names: Record<string, string> = { a: 'Asha', b: 'Ben' };
const nameOf = (id: string | null | undefined) => (id ? (names[id] ?? '') : '');
const TODAY = '2030-06-10';
const e = (action: string, detail: Record<string, unknown> = {}, actor = 'a') => ({ action, detail, actor_id: actor });

describe('describeActivity', () => {
  it('describes status and priority changes with readable names', () => {
    expect(describeActivity(e('status', { from: 'todo', to: 'in_review' }), nameOf)).toBe('Asha moved it from To Do to In Review');
    expect(describeActivity(e('priority', { from: 'low', to: 'urgent' }), nameOf)).toBe('Asha changed the priority from Low to Urgent');
  });
  it('describes dates, including removal', () => {
    expect(describeActivity(e('due_date', { from: null, to: '2030-06-11' }), nameOf, TODAY)).toBe('Asha set the due date to Tomorrow');
    expect(describeActivity(e('due_date', { from: '2030-06-11', to: null }), nameOf, TODAY)).toBe('Asha removed the due date');
  });
  it('describes people', () => {
    expect(describeActivity(e('assigned', { user: 'b' }), nameOf)).toBe('Asha assigned Ben');
    expect(describeActivity(e('unassigned', { user: 'b' }), nameOf)).toBe('Asha removed Ben from the task');
    expect(describeActivity(e('reviewer', { from: null, to: 'b' }), nameOf)).toBe('Asha set the reviewer to Ben');
    expect(describeActivity(e('reviewer', { from: 'b', to: null }), nameOf)).toBe('Asha removed the reviewer');
  });
  it('describes review steps and falls back gracefully', () => {
    expect(describeActivity(e('review_approved'), nameOf)).toBe('Asha approved the review');
    expect(describeActivity(e('review_sent_back'), nameOf)).toBe('Asha sent the task back for changes');
    expect(describeActivity(e('reopen_requested'), nameOf)).toBe('Asha asked an admin to reopen this task');
    expect(describeActivity(e('reopen_approved'), nameOf)).toBe('Asha approved the reopen request and reopened the task');
    expect(describeActivity(e('reopen_denied'), nameOf)).toBe('Asha denied the reopen request');
    expect(describeActivity(e('something_new'), nameOf)).toBe('Asha updated the task');
    expect(describeActivity({ action: 'created', detail: {}, actor_id: null }, nameOf)).toBe('Someone created this task');
  });
});
