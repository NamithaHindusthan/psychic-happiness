import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FieldRow, LabelsEditor, MultilineField } from '@/components/tasks/Fields';
import { DatePickerSheet, PersonPicker } from '@/components/tasks/Pickers';
import { Banner, Body, Button, Chip, Screen, TextField, Title } from '@/components/ui';
import { useDirectory } from '@/features/people/api';
import { useCreateTask, useTasks } from '@/features/tasks/api';
import { PRIORITIES, PRIORITY_LABEL, type TaskPriority } from '@/features/tasks/types';
import { addDays, formatDay, todayISO } from '@/lib/dates';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/providers/ThemeProvider';

type Picker = null | 'start' | 'due' | 'reviewer';

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

export default function NewTaskScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ due?: string; parent?: string }>();
  const tasks = useTasks();
  const dir = useDirectory();
  const create = useCreateTask();

  const parentId = typeof params.parent === 'string' && params.parent ? params.parent : null;
  const parent = parentId ? (tasks.data ?? []).find((t) => t.id === parentId) : undefined;
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [start, setStart] = useState<string | null>(null);
  const [due, setDue] = useState<string | null>(isDay(params.due) ? params.due : null);
  const [assignees, setAssignees] = useState<string[]>(profile ? [profile.id] : []);
  const [reviewer, setReviewer] = useState<string | null>(null);
  const [labels, setLabels] = useState<string[]>([]);
  const [more, setMore] = useState(false);
  const [picker, setPicker] = useState<Picker>(null);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onSave = () => {
    setError(null);
    if (!title.trim()) return setTitleError('Give the task a title.');
    setTitleError(null);
    if (start && due && start > due) return setError('The start date must be on or before the due date.');
    create.mutate(
      {
        parent_id: parentId,
        title,
        description,
        priority,
        start_date: start,
        due_date: due,
        reviewer_id: reviewer,
        labels,
        assignee_ids: assignees,
      },
      {
        onSuccess: (id) => router.replace({ pathname: '/task/[id]', params: { id } }),
        onError: (e) => setError(e.message),
      },
    );
  };

  const today = todayISO();
  const tomorrow = addDays(today, 1);
  const nextWeek = addDays(today, 7);
  const toggleAssignee = (id: string) =>
    setAssignees((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const dueIsQuick = due === today || due === tomorrow || due === nextWeek;
  const moreSummary = [reviewer ? `Reviewer: ${dir.nameOf(reviewer)}` : null, start ? `Starts ${formatDay(start)}` : null, labels.length ? `${labels.length} label${labels.length === 1 ? '' : 's'}` : null, description.trim() ? 'Notes' : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10}>
          <Ionicons name="close" size={26} color={colors.text} />
        </Pressable>
      </View>
      <Title>{parentId ? 'New subtask' : 'New task'}</Title>
      <Body>{parent ? `Part of “${parent.title}”. Just a title is enough.` : 'Just a title is enough. Everything else is optional.'}</Body>

      {error ? <Banner kind="error">{error}</Banner> : null}

      <TextField label={parentId ? "1. What is this subtask?" : "1. What needs to be done?"} value={title} onChangeText={setTitle} error={titleError} placeholder="Task title" maxLength={200} autoFocus />

      <Text style={step(colors.text)}>2. Who is it for?</Text>
      <View style={wrap}>
        {dir.active.map((p) => (
          <Chip
            key={p.id}
            label={p.id === profile?.id ? 'Me' : p.full_name || p.email}
            selected={assignees.includes(p.id)}
            onPress={() => toggleAssignee(p.id)}
          />
        ))}
      </View>
      <Text style={hint(colors.textMuted)}>
        {assignees.length === 0 ? 'Nobody yet. Tap a name to assign.' : `Assigned to ${assignees.map((id) => dir.nameOf(id)).join(', ')}`}
      </Text>

      <Text style={step(colors.text)}>3. When is it due?</Text>
      <View style={wrap}>
        <Chip label="Today" selected={due === today} onPress={() => setDue(due === today ? null : today)} />
        <Chip label="Tomorrow" selected={due === tomorrow} onPress={() => setDue(due === tomorrow ? null : tomorrow)} />
        <Chip label="Next week" selected={due === nextWeek} onPress={() => setDue(due === nextWeek ? null : nextWeek)} />
        <Chip label={due && !dueIsQuick ? formatDay(due) : 'Pick a date'} selected={!!due && !dueIsQuick} onPress={() => setPicker('due')} />
        {due ? <Chip label="No date" onPress={() => setDue(null)} /> : null}
      </View>

      <Text style={step(colors.text)}>4. Priority</Text>
      <View style={wrap}>
        {PRIORITIES.map((p) => (
          <Chip key={p} label={PRIORITY_LABEL[p]} selected={priority === p} onPress={() => setPriority(p)} />
        ))}
      </View>

      <Pressable
        onPress={() => setMore((m) => !m)}
        accessibilityRole="button"
        accessibilityState={{ expanded: more }}
        style={{
          marginTop: 24,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderColor: colors.border,
          borderWidth: 1,
          borderRadius: 12,
          padding: 14,
          backgroundColor: colors.surface,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>More details</Text>
          <Text numberOfLines={1} style={{ color: colors.textMuted, fontSize: 13, marginTop: 2 }}>
            {moreSummary || 'Reviewer, start date, labels, notes'}
          </Text>
        </View>
        <Ionicons name={more ? 'chevron-up' : 'chevron-down'} size={20} color={colors.textMuted} />
      </Pressable>

      {more ? (
        <View style={{ marginTop: 8 }}>
          <FieldRow label="Reviewer" icon="eye-outline" value={dir.nameOf(reviewer)} placeholder="No reviewer" onPress={() => setPicker('reviewer')} />
          <FieldRow label="Start date" icon="play-outline" value={start ? formatDay(start) : ''} onPress={() => setPicker('start')} />
          <LabelsEditor labels={labels} onChange={setLabels} />
          <MultilineField label="Notes" value={description} onChangeText={setDescription} placeholder="Add details, links or notes" />
        </View>
      ) : null}

      <View style={{ height: 20 }} />
      <Button title="Create task" onPress={onSave} loading={create.isPending} />
      <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: 'center', marginTop: 8 }}>
        Comments and the checklist can be added once the task is created.
      </Text>

      <PersonPicker
        visible={picker === 'reviewer'}
        title="Reviewer"
        people={dir.active}
        selected={reviewer ? [reviewer] : []}
        multiple={false}
        allowNone
        onClose={() => setPicker(null)}
        onChange={(ids) => setReviewer(ids[0] ?? null)}
      />
      <DatePickerSheet visible={picker === 'start'} title="Start date" value={start} max={due} onClose={() => setPicker(null)} onChange={setStart} />
      <DatePickerSheet visible={picker === 'due'} title="Due date" value={due} min={start} onClose={() => setPicker(null)} onChange={setDue} />
    </Screen>
  );
}

const wrap = { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } as const;
const step = (color: string) => ({ color, fontSize: 15, fontWeight: '700', marginTop: 20, marginBottom: 8 }) as const;
const hint = (color: string) => ({ color, fontSize: 13, marginTop: 8 }) as const;
