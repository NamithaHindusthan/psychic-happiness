import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';

import { Attachments } from '@/components/tasks/Attachments';
import { TaskCard } from '@/components/tasks/TaskCard';
import { Avatar } from '@/components/tasks/Avatar';
import { FieldRow, LabelsEditor, MultilineField } from '@/components/tasks/Fields';
import { DatePickerSheet, OptionPicker, PersonPicker } from '@/components/tasks/Pickers';
import { Banner, Body, Button, Card, Pill, Screen, TextField } from '@/components/ui';
import { useDirectory } from '@/features/people/api';
import { describeActivity } from '@/features/tasks/activity';
import {
  useAddComment,
  useChecklist,
  useDeleteComment,
  useDecideReopen,
  useDeleteTask,
  useRequestReopen,
  useTasks,
  useReviewTask,
  useSetAssignees,
  useTaskDetail,
  useUpdateTask,
  type TaskPatch,
} from '@/features/tasks/api';
import { allowedStatusMoves, assignersOf, isOverdue } from '@/features/tasks/logic';
import { PRIORITIES, PRIORITY_LABEL, STATUS_LABEL, type TaskStatus } from '@/features/tasks/types';
import { formatDay, formatTimestamp, timeAgo } from '@/lib/dates';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/providers/ThemeProvider';
import { radius, spacing } from '@/theme/colors';

type Picker = null | 'priority' | 'start' | 'due' | 'assignees' | 'reviewer';

const MOVE_LABEL: Record<TaskStatus, string> = {
  todo: 'Move to To Do',
  in_progress: 'Start work',
  in_review: 'Send for review',
  done: 'Mark as done',
};

export default function TaskDetailScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { profile, isAdmin } = useAuth();
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useTaskDetail(id);
  const allTasks = useTasks();
  const dir = useDirectory();
  const me = profile?.id ?? '';

  const update = useUpdateTask(id ?? '');
  const setAssignees = useSetAssignees(id ?? '');
  const remove = useDeleteTask();
  const checklist = useChecklist(id ?? '');
  const addComment = useAddComment(id ?? '');
  const deleteComment = useDeleteComment(id ?? '');
  const review = useReviewTask(id ?? '');
  const requestReopen = useRequestReopen(id ?? '');
  const decideReopen = useDecideReopen(id ?? '');

  const [picker, setPicker] = useState<Picker>(null);
  const [error, setError] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const [descDraft, setDescDraft] = useState<string | null>(null);
  const [newItem, setNewItem] = useState('');
  const [comment, setComment] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [askReopen, setAskReopen] = useState(false);
  const [decisionNote, setDecisionNote] = useState('');

  const detail = query.data;
  const task = detail?.task;
  const failure = (e: Error) => setError(e.message);

  if (query.isLoading) {
    return (
      <Screen>
        <Body>Loading…</Body>
      </Screen>
    );
  }
  if (!task || !detail) {
    return (
      <Screen>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={{ marginBottom: 12 }}>
          <Text style={{ color: colors.link, fontWeight: '700', fontSize: 16 }}>‹ Back</Text>
        </Pressable>
        <Banner kind="error">{query.isError ? 'Could not load this task. Check your connection.' : 'This task no longer exists.'}</Banner>
        {query.isError ? <Button title="Try again" onPress={() => void query.refetch()} /> : null}
      </Screen>
    );
  }

  const subtasks = (allTasks.data ?? []).filter((t) => t.parent_id === task.id);
  const mainTask = task.parent_id ? (allTasks.data ?? []).find((t) => t.id === task.parent_id) : undefined;
  const subtasksDone = subtasks.filter((t) => t.status === 'done').length;
  const overdue = isOverdue(task);
  // While a task is in review, the review card above is the way forward.
  const showMoves = task.status === 'in_review' ? [] : allowedStatusMoves(task, me, isAdmin);
  const canReview = task.status === 'in_review' && (task.reviewer_id === me || isAdmin);
  const canDelete = isAdmin || task.created_by === me;
  const patch = (p: TaskPatch) => {
    setError(null);
    update.mutate(p, { onError: failure });
  };
  const isDone = task.status === 'done';
  const pendingReopen = detail.reopenRequests.find((r) => r.status === 'pending');
  const lastAnswered = detail.reopenRequests.find((r) => r.status !== 'pending');
  const sendReopenRequest = () => {
    setError(null);
    requestReopen.mutate(reopenReason, {
      onSuccess: () => {
        setReopenReason('');
        setAskReopen(false);
      },
      onError: failure,
    });
  };
  const decide = (approve: boolean) => {
    if (!pendingReopen) return;
    setError(null);
    decideReopen.mutate(
      { requestId: pendingReopen.id, approve, note: decisionNote },
      { onSuccess: () => setDecisionNote(''), onError: failure },
    );
  };
  const assigners = assignersOf(task).map((a) => dir.nameOf(a)).filter(Boolean);
  const doneCount = detail.checklist.filter((c) => c.done).length;

  const saveTitle = () => {
    const next = (titleDraft ?? task.title).trim();
    setTitleDraft(null);
    if (next && next !== task.title) patch({ title: next });
  };
  const saveDescription = () => {
    const next = descDraft ?? task.description;
    setDescDraft(null);
    if (next !== task.description) patch({ description: next });
  };

  const doReview = (approve: boolean) => {
    setError(null);
    review.mutate(
      { approve, note: reviewNote },
      { onSuccess: () => setReviewNote(''), onError: failure },
    );
  };

  const confirmDelete = () =>
    Alert.alert('Delete task?', `"${task.title}" and its subtasks will be permanently deleted for everyone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => remove.mutate(task.id, { onSuccess: () => router.back(), onError: failure }),
      },
    ]);

  const addChecklistItem = () => {
    const title = newItem.trim();
    if (!title) return;
    setNewItem('');
    checklist.add.mutate({ title, position: detail.checklist.length }, { onError: failure });
  };

  const sendComment = () => {
    const body = comment.trim();
    if (!body) return;
    setComment('');
    addComment.mutate(body, {
      onError: (e) => {
        setComment(body);
        failure(e);
      },
    });
  };

  return (
    <Screen refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} tintColor={colors.primary} />}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10} style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Ionicons name="chevron-back" size={24} color={colors.link} />
          <Text style={{ color: colors.link, fontWeight: '700', fontSize: 16 }}>Back</Text>
        </Pressable>
      </View>

      {task.parent_id ? (
        <Pressable
          onPress={() => router.replace({ pathname: '/task/[id]', params: { id: task.parent_id as string } })}
          accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}
        >
          <Ionicons name="return-up-back-outline" size={18} color={colors.link} />
          <Text numberOfLines={1} style={{ color: colors.link, fontWeight: '700', flex: 1 }}>
            Subtask of {mainTask?.title ?? 'a task'}
          </Text>
        </Pressable>
      ) : null}

      {error ? <Banner kind="error">{error}</Banner> : null}

      <TextField
        label="Title"
        value={titleDraft ?? task.title}
        onChangeText={setTitleDraft}
        onBlur={saveTitle}
        maxLength={200}
        multiline
      />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: spacing.md }}>
        <Pill label={STATUS_LABEL[task.status]} tone={task.status === 'done' ? 'success' : task.status === 'in_review' ? 'accent' : 'neutral'} />
        {overdue ? <Pill label="Overdue" tone="danger" /> : null}
        {task.completed_at ? <Pill label={`Finished ${formatTimestamp(task.completed_at)}`} tone="success" /> : null}
      </View>

      <View
        style={{
          backgroundColor: colors.surfaceAlt,
          borderRadius: radius.md,
          padding: spacing.md,
          marginBottom: spacing.md,
          gap: 4,
        }}
      >
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>
          Created by {dir.nameOf(task.created_by) || 'someone'} · {formatTimestamp(task.created_at)}
        </Text>
        {assigners.length ? (
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>Assigned by {assigners.join(', ')}</Text>
        ) : null}
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>
          Updated {timeAgo(task.updated_at)}
          {task.updated_by ? ` by ${dir.nameOf(task.updated_by)}` : ''} ({formatTimestamp(task.updated_at)})
        </Text>
      </View>

      {isDone ? (
        <Card>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>This task is done</Text>
          <Text style={{ color: colors.textMuted, marginTop: 6, lineHeight: 20 }}>
            {isAdmin
              ? 'It is locked for members. You can reopen it at any time.'
              : 'It is locked. Only an admin can reopen it. You can ask for that below.'}
          </Text>
          {pendingReopen ? (
            <View style={{ marginTop: 10 }}>
              <Banner kind="info">
                {dir.nameOf(pendingReopen.requested_by) || 'Someone'} asked to reopen it ({timeAgo(pendingReopen.created_at)}): “{pendingReopen.reason}”
              </Banner>
              {isAdmin ? (
                <>
                  <TextField label="Note (optional)" value={decisionNote} onChangeText={setDecisionNote} multiline maxLength={1000} />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Button title="Approve reopen" onPress={() => decide(true)} loading={decideReopen.isPending} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Button title="Deny" variant="secondary" onPress={() => decide(false)} disabled={decideReopen.isPending} />
                    </View>
                  </View>
                </>
              ) : (
                <Text style={{ color: colors.textMuted, fontSize: 13 }}>Waiting for an admin to answer.</Text>
              )}
            </View>
          ) : !isAdmin ? (
            <View style={{ marginTop: 10 }}>
              {lastAnswered?.status === 'denied' ? (
                <Banner kind="error">
                  Your last request was denied{lastAnswered.decision_note ? `: “${lastAnswered.decision_note}”` : '.'}
                </Banner>
              ) : null}
              {askReopen ? (
                <>
                  <TextField label="Why does it need to be reopened?" value={reopenReason} onChangeText={setReopenReason} multiline maxLength={1000} autoFocus />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Button title="Send request" onPress={sendReopenRequest} loading={requestReopen.isPending} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Button title="Cancel" variant="secondary" onPress={() => setAskReopen(false)} />
                    </View>
                  </View>
                </>
              ) : (
                <Button title="Request reopen" variant="secondary" onPress={() => setAskReopen(true)} />
              )}
            </View>
          ) : null}
        </Card>
      ) : null}

      {canReview ? (
        <Card>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>Review this task</Text>
          <Text style={{ color: colors.textMuted, marginVertical: 6, lineHeight: 20 }}>
            Approve it to mark it Done, or send it back with a note about what needs to change.
          </Text>
          <TextField label="Note (required when sending back)" value={reviewNote} onChangeText={setReviewNote} multiline maxLength={4000} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Button title="Approve" onPress={() => doReview(true)} loading={review.isPending} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Send back" variant="secondary" onPress={() => doReview(false)} disabled={review.isPending} />
            </View>
          </View>
        </Card>
      ) : null}

      {task.status === 'in_review' && !canReview ? (
        <Banner kind="info">
          Waiting for {dir.nameOf(task.reviewer_id) || 'the reviewer'} to approve or send this back.
        </Banner>
      ) : null}

      {showMoves.length > 0 ? (
        <View style={{ gap: 8, marginBottom: spacing.md }}>
          {showMoves.map((m) => (
            <Button
              key={m}
              title={isDone ? (m === 'todo' ? 'Reopen as To Do' : m === 'in_progress' ? 'Reopen as In Progress' : 'Reopen as In Review') : MOVE_LABEL[m]}
              variant={!isDone && (m === 'in_review' || m === 'done') ? 'primary' : 'secondary'}
              disabled={update.isPending}
              onPress={() => patch({ status: m })}
            />
          ))}
        </View>
      ) : null}
      {task.status !== 'in_review' && !task.reviewer_id && task.status !== 'done' ? (
        <Text style={{ color: colors.textMuted, fontSize: 13, marginBottom: spacing.md }}>
          Set a reviewer below to unlock &quot;Send for review&quot;.
        </Text>
      ) : null}

      {task.status !== 'in_review' && task.status !== 'done' && task.reviewer_id && !showMoves.includes('done') ? (
        <Text style={{ color: colors.textMuted, fontSize: 13, marginBottom: spacing.md }}>
          When the work is finished, tap &quot;Send for review&quot;. {dir.nameOf(task.reviewer_id) || 'The reviewer'} approves it and the task becomes Done.
        </Text>
      ) : null}

      <FieldRow label="Assignees" icon="people-outline" value={task.assignee_ids.map((a) => dir.nameOf(a)).join(', ')} placeholder="Nobody" onPress={() => setPicker('assignees')} />
      <FieldRow label="Reviewer" icon="eye-outline" value={dir.nameOf(task.reviewer_id)} placeholder="No reviewer" onPress={() => setPicker('reviewer')} />
      <FieldRow label="Priority" icon="flag-outline" value={PRIORITY_LABEL[task.priority]} onPress={() => setPicker('priority')} />
      <FieldRow label="Start date" icon="play-outline" value={task.start_date ? formatDay(task.start_date) : ''} onPress={() => setPicker('start')} />
      <FieldRow label="Due date" icon="calendar-outline" value={task.due_date ? formatDay(task.due_date) : ''} onPress={() => setPicker('due')} />
      <LabelsEditor labels={task.labels} onChange={(labels) => patch({ labels })} />

      <MultilineField
        label="Description"
        value={descDraft ?? task.description}
        onChangeText={setDescDraft}
        onBlur={saveDescription}
        placeholder="Add details, links or notes"
      />

      <Text style={sectionTitle(colors.text)}>
        Checklist{detail.checklist.length ? `  ${doneCount}/${detail.checklist.length}` : ''}
      </Text>
      {detail.checklist.map((item) => (
        <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 10 }}>
          <Pressable
            onPress={() => checklist.toggle.mutate({ id: item.id, done: !item.done }, { onError: failure })}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: item.done }}
            accessibilityLabel={item.title}
            hitSlop={8}
          >
            <Ionicons name={item.done ? 'checkbox' : 'square-outline'} size={26} color={item.done ? colors.primary : colors.textMuted} />
          </Pressable>
          <Text
            style={{ flex: 1, color: item.done ? colors.textMuted : colors.text, fontSize: 15, textDecorationLine: item.done ? 'line-through' : 'none' }}
          >
            {item.title}
          </Text>
          <Pressable onPress={() => checklist.remove.mutate(item.id, { onError: failure })} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove ${item.title}`}>
            <Ionicons name="close" size={20} color={colors.textMuted} />
          </Pressable>
        </View>
      ))}
      <InlineAdd value={newItem} onChangeText={setNewItem} onSubmit={addChecklistItem} placeholder="Add a checklist item" />

      {!task.parent_id ? (
        <View>
          <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700', marginTop: 24, marginBottom: 8 }}>
            Subtasks{subtasks.length ? `  ${subtasksDone}/${subtasks.length} done` : ''}
          </Text>
          {subtasks.map((c) => (
            <TaskCard
              key={c.id}
              task={c}
              nameOf={dir.nameOf}
              onPress={() => router.push({ pathname: '/task/[id]', params: { id: c.id } })}
            />
          ))}
          {subtasks.length === 0 ? (
            <Text style={{ color: colors.textMuted, marginBottom: 8 }}>
              Break this task into smaller tasks. Each subtask has its own person, dates and status.
            </Text>
          ) : null}
          {isDone ? (
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>Reopen this task to add subtasks.</Text>
          ) : (
            <Button
              title="Add subtask"
              variant="secondary"
              onPress={() => router.push({ pathname: '/task/new', params: { parent: task.id } })}
            />
          )}
          {subtasks.length > 0 && subtasksDone < subtasks.length ? (
            <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 8 }}>
              This task can be marked done once every subtask is done.
            </Text>
          ) : null}
        </View>
      ) : null}

      <Attachments taskId={task.id} me={me} isAdmin={isAdmin} nameOf={dir.nameOf} />

      <Text style={sectionTitle(colors.text)}>Comments</Text>
      {detail.comments.length === 0 ? <Text style={{ color: colors.textMuted, marginBottom: 8 }}>No comments yet.</Text> : null}
      {detail.comments.map((c) => {
        const tone = c.kind === 'review_approved' ? colors.successSoft : c.kind === 'review_feedback' ? colors.dangerSoft : colors.surface;
        const canRemove = c.author_id === me || isAdmin;
        return (
          <View
            key={c.id}
            style={{ backgroundColor: tone, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <Avatar id={c.author_id} name={dir.nameOf(c.author_id)} size={26} />
              <Text style={{ color: colors.text, fontWeight: '700', flex: 1 }}>{dir.nameOf(c.author_id) || 'Someone'}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>{formatTimestamp(c.created_at)}</Text>
            </View>
            {c.kind !== 'comment' ? (
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 12, marginBottom: 4 }}>
                {c.kind === 'review_approved' ? 'APPROVED' : 'SENT BACK FOR CHANGES'}
              </Text>
            ) : null}
            <Text style={{ color: colors.text, fontSize: 15, lineHeight: 22 }}>{c.body}</Text>
            {canRemove && c.kind === 'comment' ? (
              <Pressable
                onPress={() => deleteComment.mutate(c.id, { onError: failure })}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Delete comment"
                style={{ alignSelf: 'flex-end', marginTop: 4 }}
              >
                <Text style={{ color: colors.textMuted, fontSize: 13 }}>Delete</Text>
              </Pressable>
            ) : null}
          </View>
        );
      })}
      <InlineAdd value={comment} onChangeText={setComment} onSubmit={sendComment} placeholder="Write a comment" multiline icon="send" />

      <Pressable onPress={() => setShowHistory((s) => !s)} accessibilityRole="button" style={{ marginTop: spacing.xl, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>History</Text>
        <Ionicons name={showHistory ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
      </Pressable>
      {showHistory
        ? detail.activity.map((a) => (
            <View key={a.id} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <Text style={{ color: colors.text, fontSize: 14, lineHeight: 20 }}>{describeActivity(a, dir.nameOf)}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>{formatTimestamp(a.created_at)}</Text>
            </View>
          ))
        : null}

      {canDelete ? (
        <View style={{ marginTop: spacing.xl }}>
          <Button title="Delete task" variant="danger" onPress={confirmDelete} loading={remove.isPending} />
        </View>
      ) : null}

      <OptionPicker
        visible={picker === 'priority'}
        title="Priority"
        options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))}
        value={task.priority}
        onClose={() => setPicker(null)}
        onChange={(priority) => patch({ priority })}
      />
      <PersonPicker
        visible={picker === 'assignees'}
        title="Assign to"
        people={dir.active}
        selected={task.assignee_ids}
        multiple
        onClose={() => setPicker(null)}
        onChange={(next) => {
          setError(null);
          setAssignees.mutate({ current: task.assignee_ids, next }, { onError: failure });
        }}
      />
      <PersonPicker
        visible={picker === 'reviewer'}
        title="Reviewer"
        people={dir.active}
        selected={task.reviewer_id ? [task.reviewer_id] : []}
        multiple={false}
        allowNone
        onClose={() => setPicker(null)}
        onChange={(ids) => patch({ reviewer_id: ids[0] ?? null })}
      />
      <DatePickerSheet visible={picker === 'start'} title="Start date" value={task.start_date} max={task.due_date} onClose={() => setPicker(null)} onChange={(start_date) => patch({ start_date })} />
      <DatePickerSheet visible={picker === 'due'} title="Due date" value={task.due_date} min={task.start_date} onClose={() => setPicker(null)} onChange={(due_date) => patch({ due_date })} />
    </Screen>
  );
}

const sectionTitle = (color: string) => ({ color, fontSize: 18, fontWeight: '700', marginTop: 24, marginBottom: 8 }) as const;

function InlineAdd({
  value,
  onChangeText,
  onSubmit,
  placeholder,
  multiline,
  icon = 'add-circle',
}: {
  value: string;
  onChangeText: (v: string) => void;
  onSubmit: () => void;
  placeholder: string;
  multiline?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.inputBackground,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: radius.md,
        paddingHorizontal: spacing.md,
        minHeight: 48,
        marginTop: 6,
      }}
    >
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={multiline ? undefined : onSubmit}
        placeholder={placeholder}
        placeholderTextColor={colors.placeholder}
        accessibilityLabel={placeholder}
        multiline={multiline}
        maxLength={multiline ? 4000 : 200}
        style={{ flex: 1, color: colors.text, fontSize: 15, paddingVertical: 10, maxHeight: 120 }}
        returnKeyType={multiline ? 'default' : 'done'}
      />
      <Pressable onPress={onSubmit} hitSlop={10} accessibilityRole="button" accessibilityLabel={placeholder}>
        <Ionicons name={icon} size={26} color={value.trim() ? colors.primary : colors.placeholder} />
      </Pressable>
    </View>
  );
}
