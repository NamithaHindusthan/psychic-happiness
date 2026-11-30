import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, RefreshControl, Text, View } from 'react-native';

import { Banner, Body, Button, Card, EmptyState, Screen, TextField, Title } from '@/components/ui';
import { useCreateProject, useDeleteProject, useProjects, useTasks, useUpdateProject } from '@/features/tasks/api';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/providers/ThemeProvider';

const COLORS = ['#323D25', '#B08D4A', '#A8573A', '#4F7A6B', '#6B5B95', '#3F6E8C', '#8A4B5C', '#7A7A3A'];

export default function ProjectsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { profile, isAdmin } = useAuth();
  const projects = useProjects();
  const tasks = useTasks();
  const create = useCreateProject();
  const update = useUpdateProject();
  const remove = useDeleteProject();
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLORS[0]!);
  const [error, setError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const counts = new Map<string, number>();
  (tasks.data ?? []).forEach((t) => counts.set(t.project_id, (counts.get(t.project_id) ?? 0) + 1));
  const list = (projects.data ?? []).filter((p) => showArchived || !p.archived);

  const onCreate = () => {
    setError(null);
    if (!name.trim()) return setError('Give the project a name.');
    create.mutate(
      { name, color },
      { onSuccess: () => setName(''), onError: (e) => setError(e.message) },
    );
  };

  const confirmDelete = (id: string, projectName: string) =>
    Alert.alert(
      'Delete project?',
      `"${projectName}" and ALL of its tasks will be permanently deleted. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => remove.mutate(id, { onError: (e) => setError(e.message) }) },
      ],
    );

  return (
    <Screen refreshControl={<RefreshControl refreshing={projects.isRefetching} onRefresh={() => void projects.refetch()} tintColor={colors.primary} />}>
      <Pressable onPress={() => router.back()} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
        <Ionicons name="chevron-back" size={22} color={colors.link} />
        <Text style={{ color: colors.link, fontWeight: '700', fontSize: 16 }}>Back</Text>
      </Pressable>
      <Title>Projects</Title>
      <Body>Group related tasks together, for example a client, a campaign or a team.</Body>

      {error ? <Banner kind="error">{error}</Banner> : null}

      <Card>
        <TextField label="New project" value={name} onChangeText={setName} placeholder="e.g. Website redesign" maxLength={60} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          {COLORS.map((c) => (
            <Pressable
              key={c}
              onPress={() => setColor(c)}
              accessibilityRole="button"
              accessibilityLabel={`Colour ${c}`}
              accessibilityState={{ selected: color === c }}
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: c,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: color === c ? 3 : 0,
                borderColor: colors.text,
              }}
            />
          ))}
        </View>
        <Button title="Add project" onPress={onCreate} loading={create.isPending} />
      </Card>

      {list.length === 0 ? (
        <EmptyState icon="folder-open-outline" title="No projects yet" hint="Create one above, then add tasks to it." />
      ) : null}
      {list.map((p) => {
        const canDelete = isAdmin || p.created_by === profile?.id;
        return (
          <Card key={p.id}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: p.color }} />
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700', flex: 1 }}>
                {p.name}
                {p.archived ? '  (archived)' : ''}
              </Text>
              <Text style={{ color: colors.textMuted }}>{counts.get(p.id) ?? 0} tasks</Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <View style={{ flex: 1 }}>
                <Button
                  title={p.archived ? 'Restore' : 'Archive'}
                  variant="secondary"
                  onPress={() => update.mutate({ id: p.id, patch: { archived: !p.archived } }, { onError: (e) => setError(e.message) })}
                />
              </View>
              {canDelete ? (
                <View style={{ flex: 1 }}>
                  <Button title="Delete" variant="danger" onPress={() => confirmDelete(p.id, p.name)} />
                </View>
              ) : null}
            </View>
          </Card>
        );
      })}
      <Button title={showArchived ? 'Hide archived projects' : 'Show archived projects'} variant="secondary" onPress={() => setShowArchived((s) => !s)} />
    </Screen>
  );
}
