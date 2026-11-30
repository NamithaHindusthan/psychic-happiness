import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Board } from '@/components/tasks/Board';
import { Sheet } from '@/components/tasks/Sheet';
import { TaskCard } from '@/components/tasks/TaskCard';
import { Button, Chip, EmptyState, Fab, Segmented } from '@/components/ui';
import { useDirectory } from '@/features/people/api';
import { useMoveTask, useProjects, useReopenRequests, useTasks } from '@/features/tasks/api';
import {
  activeFilterCount,
  allLabels,
  DEFAULT_FILTERS,
  allowedStatusMoves,
  filterTasks,
  SCOPE_LABEL,
  SORT_LABEL,
  sortTasks,
  type SortBy,
  type Filters,
  type Scope,
} from '@/features/tasks/logic';
import { PRIORITIES, PRIORITY_LABEL, STATUS_LABEL, STATUSES } from '@/features/tasks/types';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/providers/ThemeProvider';
import { fonts, radius, spacing } from '@/theme/colors';

const SORTS: SortBy[] = ['due', 'updated', 'newest'];
const BASE_SCOPES: Scope[] = ['mine', 'created', 'review', 'overdue', 'all'];
const isScope = (v: unknown): v is Scope => typeof v === 'string' && (['mine', 'created', 'review', 'overdue', 'reopen', 'all'] as string[]).includes(v);

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

export default function TasksScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { profile, isAdmin } = useAuth();
  const params = useLocalSearchParams<{ scope?: string }>();
  const tasks = useTasks();
  const projects = useProjects();
  const dir = useDirectory();
  const move = useMoveTask();
  const reopen = useReopenRequests();
  const me = profile?.id ?? '';

  const [view, setView] = useState<'list' | 'board'>('list');
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [sheet, setSheet] = useState(false);

  // A scope passed from the Home cards takes effect when it changes.
  const [lastParam, setLastParam] = useState<string | undefined>(undefined);
  if (params.scope !== lastParam) {
    setLastParam(params.scope);
    if (isScope(params.scope)) setFilters((f) => ({ ...f, scope: params.scope as Scope }));
  }

  const projectMap = useMemo(() => new Map((projects.data ?? []).map((p) => [p.id, p] as const)), [projects.data]);
  const labels = useMemo(() => allLabels(tasks.data ?? []), [tasks.data]);
  const reopenIds = useMemo(() => new Set((reopen.data ?? []).map((r) => r.task_id)), [reopen.data]);
  const visible = useMemo(
    () => sortTasks(filterTasks(tasks.data ?? [], filters, me, undefined, { reopenTaskIds: reopenIds }), filters.sort),
    [tasks.data, filters, me, reopenIds],
  );
  const scopes: Scope[] = isAdmin ? [...BASE_SCOPES.slice(0, 4), 'reopen', 'all'] : BASE_SCOPES;
  const narrowing = activeFilterCount(filters);
  const refreshing = tasks.isRefetching;
  const refresh = () => {
    void tasks.refetch();
    void projects.refetch();
    void reopen.refetch();
    void dir.refetch();
  };

  const open = (id: string) => router.push({ pathname: '/task/[id]', params: { id } });
  const onMove = (id: string, status: Parameters<typeof move.mutate>[0]['status']) => {
    const task = (tasks.data ?? []).find((t) => t.id === id);
    if (task && !allowedStatusMoves(task, me, isAdmin).includes(status)) {
      Alert.alert(
        'Cannot move this task',
        task.status === 'done'
          ? 'This task is done. Open it and tap "Request reopen" to ask an admin.'
          : task.status === 'in_review'
            ? 'Only the reviewer can approve or send back a task in review. Open it for details.'
            : 'Open the task to move it. Some moves need a reviewer or a review first.',
      );
      return;
    }
    move.mutate({ id, status }, { onError: (e) => Alert.alert('Could not move task', e.message) });
  };

  const empty = (
    <EmptyState
      icon="checkbox-outline"
      title={tasks.isLoading ? 'Loading…' : narrowing || filters.scope !== 'all' ? 'No tasks match' : 'No tasks yet'}
      hint={
        tasks.isError
          ? 'Could not load tasks. Pull down to retry.'
          : filters.scope === 'review'
            ? 'Tasks waiting for your review will appear here.'
            : filters.scope === 'reopen'
              ? 'Requests to reopen finished tasks will appear here.'
              : 'Try another view above, or tap + to add a task.'
      }
    />
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top + spacing.md }}>
      <View style={{ paddingHorizontal: spacing.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ color: colors.text, fontSize: 28, fontWeight: '700', fontFamily: fonts.display }}>Tasks</Text>
          <Pressable
            onPress={() => router.push('/projects')}
            accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8 }}
          >
            <Ionicons name="folder-open-outline" size={20} color={colors.link} />
            <Text style={{ color: colors.link, fontWeight: '700', fontSize: 15 }}>Projects</Text>
          </Pressable>
        </View>

        <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm, alignItems: 'center' }}>
          <View
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: colors.inputBackground,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: radius.md,
              paddingHorizontal: spacing.md,
              minHeight: 44,
            }}
          >
            <Ionicons name="search" size={18} color={colors.textMuted} />
            <TextInput
              value={filters.search}
              onChangeText={(search) => setFilters((f) => ({ ...f, search }))}
              placeholder="Search tasks"
              placeholderTextColor={colors.placeholder}
              accessibilityLabel="Search tasks"
              style={{ flex: 1, color: colors.text, fontSize: 15, marginLeft: 8, paddingVertical: 8 }}
              returnKeyType="search"
            />
            {filters.search ? (
              <Pressable onPress={() => setFilters((f) => ({ ...f, search: '' }))} hitSlop={10} accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={18} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
          <Pressable
            onPress={() => setSheet(true)}
            accessibilityRole="button"
            accessibilityLabel="Filters"
            style={{
              minHeight: 44,
              minWidth: 44,
              borderRadius: radius.md,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: narrowing ? colors.primary : colors.surface,
              borderColor: narrowing ? colors.primary : colors.border,
              borderWidth: 1,
            }}
          >
            <Ionicons name="options" size={22} color={narrowing ? colors.onPrimary : colors.text} />
            {narrowing > 0 ? (
              <Text style={{ position: 'absolute', top: 1, right: 5, color: colors.onPrimary, fontSize: 11, fontWeight: '800' }}>
                {narrowing}
              </Text>
            ) : null}
          </Pressable>
        </View>
      </View>

      <View style={{ height: 52 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm, alignItems: 'center' }}>
          {scopes.map((s) => (
            <Chip key={s} label={s === 'reopen' && reopen.data?.length ? `${SCOPE_LABEL[s]} (${reopen.data.length})` : SCOPE_LABEL[s]} selected={filters.scope === s} onPress={() => setFilters((f) => ({ ...f, scope: s }))} />
          ))}
        </ScrollView>
      </View>

      <View style={{ paddingHorizontal: spacing.lg, marginBottom: spacing.sm }}>
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'list', label: 'List' },
            { value: 'board', label: 'Board' },
          ]}
        />
      </View>

      {view === 'list' ? (
        <FlatList
          data={visible}
          keyExtractor={(t) => t.id}
          contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: 110, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
          ListEmptyComponent={empty}
          renderItem={({ item }) => (
            <TaskCard task={item} project={projectMap.get(item.project_id)} nameOf={dir.nameOf} onPress={() => open(item.id)} />
          )}
        />
      ) : visible.length === 0 ? (
        empty
      ) : (
        <Board tasks={visible} projects={projectMap} nameOf={dir.nameOf} onOpen={open} onMove={onMove} />
      )}

      <Fab label="New task" onPress={() => router.push('/task/new')} />

      <Sheet visible={sheet} title="Filters" onClose={() => setSheet(false)}>
        <Text style={sectionStyle(colors.textMuted)}>Status</Text>
        <View style={wrap}>
          {STATUSES.map((s) => (
            <Chip key={s} label={STATUS_LABEL[s]} selected={filters.statuses.includes(s)} onPress={() => setFilters((f) => ({ ...f, statuses: toggle(f.statuses, s) }))} />
          ))}
        </View>
        <Text style={sectionStyle(colors.textMuted)}>Priority</Text>
        <View style={wrap}>
          {PRIORITIES.map((p) => (
            <Chip key={p} label={PRIORITY_LABEL[p]} selected={filters.priorities.includes(p)} onPress={() => setFilters((f) => ({ ...f, priorities: toggle(f.priorities, p) }))} />
          ))}
        </View>
        <Text style={sectionStyle(colors.textMuted)}>Sort by</Text>
        <View style={wrap}>
          {SORTS.map((o) => (
            <Chip key={o} label={SORT_LABEL[o]} selected={filters.sort === o} onPress={() => setFilters((f) => ({ ...f, sort: o }))} />
          ))}
        </View>
        <Text style={sectionStyle(colors.textMuted)}>Project</Text>
        <View style={wrap}>
          {(projects.data ?? []).filter((p) => !p.archived).map((p) => (
            <Chip key={p.id} label={p.name} color={p.color} selected={filters.projectId === p.id} onPress={() => setFilters((f) => ({ ...f, projectId: f.projectId === p.id ? null : p.id }))} />
          ))}
        </View>
        <Text style={sectionStyle(colors.textMuted)}>Assigned to</Text>
        <View style={wrap}>
          {dir.active.map((p) => (
            <Chip key={p.id} label={p.id === me ? 'Me' : p.full_name || p.email} selected={filters.assigneeId === p.id} onPress={() => setFilters((f) => ({ ...f, assigneeId: f.assigneeId === p.id ? null : p.id }))} />
          ))}
        </View>
        <Text style={sectionStyle(colors.textMuted)}>Assigned by</Text>
        <View style={wrap}>
          {dir.active.map((p) => (
            <Chip key={p.id} label={p.id === me ? 'Me' : p.full_name || p.email} selected={filters.assignedById === p.id} onPress={() => setFilters((f) => ({ ...f, assignedById: f.assignedById === p.id ? null : p.id }))} />
          ))}
        </View>
        {labels.length > 0 ? (
          <>
            <Text style={sectionStyle(colors.textMuted)}>Label</Text>
            <View style={wrap}>
              {labels.map((l) => (
                <Chip key={l} label={l} selected={filters.label === l} onPress={() => setFilters((f) => ({ ...f, label: f.label === l ? null : l }))} />
              ))}
            </View>
          </>
        ) : null}
        <Text style={sectionStyle(colors.textMuted)}>Finished tasks</Text>
        <View style={wrap}>
          <Chip label={filters.hideDone ? 'Hidden' : 'Shown'} selected={!filters.hideDone} onPress={() => setFilters((f) => ({ ...f, hideDone: !f.hideDone }))} />
        </View>
        <View style={{ marginTop: spacing.lg }}>
          <Button
            title="Clear all filters"
            variant="secondary"
            onPress={() => setFilters((f) => ({ ...DEFAULT_FILTERS, scope: f.scope, sort: f.sort }))}
          />
        </View>
      </Sheet>
    </View>
  );
}

const wrap = { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } as const;
const sectionStyle = (color: string) =>
  ({ color, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 16, marginBottom: 8 }) as const;
