import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { RefreshControl, Text, View } from 'react-native';

import { CalendarGrid, type DayMark } from '@/components/tasks/CalendarGrid';
import { TaskCard } from '@/components/tasks/TaskCard';
import { Card, EmptyState, Fab, Screen, Segmented, Title } from '@/components/ui';
import { useDirectory } from '@/features/people/api';
import { useProjects, useTasks } from '@/features/tasks/api';
import { isOverdue, sortTasks, tasksByDay } from '@/features/tasks/logic';
import { formatDay, shiftMonth, todayISO } from '@/lib/dates';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/providers/ThemeProvider';
import { spacing } from '@/theme/colors';

export default function CalendarScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { profile } = useAuth();
  const tasks = useTasks();
  const projects = useProjects();
  const dir = useDirectory();
  const me = profile?.id ?? '';

  const today = todayISO();
  const [cursor, setCursor] = useState({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 });
  const [selected, setSelected] = useState<string>(today);
  const [who, setWho] = useState<'mine' | 'all'>('mine');

  const pool = useMemo(
    () => (tasks.data ?? []).filter((t) => (who === 'all' ? true : t.assignee_ids.includes(me))),
    [tasks.data, who, me],
  );
  const byDay = useMemo(() => tasksByDay(pool), [pool]);
  const marks = useMemo(() => {
    const out: Record<string, DayMark> = {};
    for (const [day, list] of Object.entries(byDay)) {
      out[day] = { count: list.length, overdue: list.some((t) => isOverdue(t, today)) };
    }
    return out;
  }, [byDay, today]);

  const projectMap = new Map((projects.data ?? []).map((p) => [p.id, p] as const));
  const dayTasks = sortTasks(byDay[selected] ?? []);
  const undated = pool.filter((t) => !t.due_date && t.status !== 'done').length;
  const refresh = () => {
    void tasks.refetch();
    void projects.refetch();
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen refreshControl={<RefreshControl refreshing={tasks.isRefetching} onRefresh={refresh} tintColor={colors.primary} />}>
        <Title>Calendar</Title>
        <View style={{ marginBottom: spacing.lg }}>
          <Segmented
            value={who}
            onChange={setWho}
            options={[
              { value: 'mine', label: 'My tasks' },
              { value: 'all', label: 'Everyone' },
            ]}
          />
        </View>

        <Card>
          <CalendarGrid
            year={cursor.year}
            month={cursor.month}
            onMonthChange={(d) => setCursor((c) => shiftMonth(c.year, c.month, d))}
            selected={selected}
            marks={marks}
            onSelect={(d) => {
              setSelected(d);
              if (Number(d.slice(5, 7)) - 1 !== cursor.month) setCursor({ year: Number(d.slice(0, 4)), month: Number(d.slice(5, 7)) - 1 });
            }}
          />
        </Card>

        <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700', marginVertical: spacing.sm }}>
          {formatDay(selected, today)}
        </Text>
        {dayTasks.length === 0 ? (
          <EmptyState icon="calendar-outline" title="Nothing due this day" hint="Tap + to add a task with a due date." />
        ) : (
          dayTasks.map((t) => (
            <TaskCard
              key={t.id}
              task={t}
              project={projectMap.get(t.project_id)}
              nameOf={dir.nameOf}
              onPress={() => router.push({ pathname: '/task/[id]', params: { id: t.id } })}
            />
          ))
        )}
        {undated > 0 ? (
          <Text style={{ color: colors.textMuted, marginTop: spacing.md, textAlign: 'center' }}>
            {undated} open {undated === 1 ? 'task has' : 'tasks have'} no due date.
          </Text>
        ) : null}
        <View style={{ height: 80 }} />
      </Screen>
      <Fab label="New task" onPress={() => router.push({ pathname: '/task/new', params: { due: selected } })} />
    </View>
  );
}
