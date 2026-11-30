import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FieldRow, LabelsEditor, MultilineField } from '@/components/tasks/Fields';
import { DatePickerSheet, OptionPicker, PersonPicker } from '@/components/tasks/Pickers';
import { Banner, Body, Button, EmptyState, Screen, TextField, Title } from '@/components/ui';
import { useDirectory } from '@/features/people/api';
import { useCreateTask, useProjects } from '@/features/tasks/api';
import { PRIORITIES, PRIORITY_LABEL, type TaskPriority } from '@/features/tasks/types';
import { formatDay } from '@/lib/dates';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/providers/ThemeProvider';

type Picker = null | 'project' | 'priority' | 'start' | 'due' | 'assignees' | 'reviewer';

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

export default function NewTaskScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ due?: string; project?: string }>();
  const projects = useProjects();
  const dir = useDirectory();
  const create = useCreateTask();

  const open = (projects.data ?? []).filter((p) => !p.archived);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState<string | null>(params.project ?? null);
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [start, setStart] = useState<string | null>(null);
  const [due, setDue] = useState<string | null>(isDay(params.due) ? params.due : null);
  const [assignees, setAssignees] = useState<string[]>(profile ? [profile.id] : []);
  const [reviewer, setReviewer] = useState<string | null>(null);
  const [labels, setLabels] = useState<string[]>([]);
  const [picker, setPicker] = useState<Picker>(null);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const chosenProject = open.find((p) => p.id === projectId) ?? open[0];

  const onSave = () => {
    setError(null);
    if (!title.trim()) return setTitleError('Give the task a title.');
    setTitleError(null);
    if (!chosenProject) return setError('Create a project first.');
    if (start && due && start > due) return setError('The start date must be on or before the due date.');
    create.mutate(
      {
        project_id: chosenProject.id,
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

  if (projects.isSuccess && open.length === 0) {
    return (
      <Screen>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
          <Ionicons name="close" size={24} color={colors.link} />
          <Text style={{ color: colors.link, fontWeight: '700', fontSize: 16 }}>Close</Text>
        </Pressable>
        <EmptyState icon="folder-open-outline" title="Create a project first" hint="Every task lives in a project. Make one, then come back." />
        <Button title="Create a project" onPress={() => router.replace('/projects')} />
      </Screen>
    );
  }

  const assigneeNames = assignees.map((id) => dir.nameOf(id)).join(', ');

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Ionicons name="close" size={26} color={colors.text} />
        </Pressable>
      </View>
      <Title>New task</Title>
      <Body>Fill in what you know. You can change everything later.</Body>

      {error ? <Banner kind="error">{error}</Banner> : null}

      <TextField label="Title" value={title} onChangeText={setTitle} error={titleError} placeholder="What needs to be done?" maxLength={200} autoFocus />

      <FieldRow label="Project" icon="folder-outline" value={chosenProject?.name} onPress={() => setPicker('project')} />
      <FieldRow label="Assignees" icon="people-outline" value={assigneeNames} placeholder="Nobody" onPress={() => setPicker('assignees')} />
      <FieldRow label="Reviewer" icon="eye-outline" value={dir.nameOf(reviewer)} placeholder="No reviewer" onPress={() => setPicker('reviewer')} />
      <FieldRow label="Priority" icon="flag-outline" value={PRIORITY_LABEL[priority]} onPress={() => setPicker('priority')} />
      <FieldRow label="Start date" icon="play-outline" value={start ? formatDay(start) : ''} onPress={() => setPicker('start')} />
      <FieldRow label="Due date" icon="calendar-outline" value={due ? formatDay(due) : ''} onPress={() => setPicker('due')} />
      <LabelsEditor labels={labels} onChange={setLabels} />
      <MultilineField label="Description" value={description} onChangeText={setDescription} placeholder="Add details, links or notes" />

      <View style={{ height: 16 }} />
      <Button title="Create task" onPress={onSave} loading={create.isPending} />
      <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: 'center', marginTop: 8 }}>
        Files, comments and the checklist can be added once the task is created.
      </Text>

      <OptionPicker
        visible={picker === 'project'}
        title="Project"
        options={open.map((p) => ({ value: p.id, label: p.name, color: p.color }))}
        value={chosenProject?.id ?? null}
        onClose={() => setPicker(null)}
        onChange={setProjectId}
      />
      <OptionPicker
        visible={picker === 'priority'}
        title="Priority"
        options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))}
        value={priority}
        onClose={() => setPicker(null)}
        onChange={setPriority}
      />
      <PersonPicker
        visible={picker === 'assignees'}
        title="Assign to"
        people={dir.active}
        selected={assignees}
        multiple
        onClose={() => setPicker(null)}
        onChange={setAssignees}
      />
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
