import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Linking, Pressable, RefreshControl, Text, View } from 'react-native';

import { TaskCard } from '@/components/tasks/TaskCard';
import { Banner, Body, Card, EmptyState, Fab, Pill, Screen, Title } from '@/components/ui';
import { useDirectory } from '@/features/people/api';
import { useUpdateCheck } from '@/features/updates/api';
import { unreadCount, useNotifications } from '@/features/notifications/api';
import { useReopenRequests, useTasks } from '@/features/tasks/api';
import { buildExtras, dashboardCounts, upcomingFor } from '@/features/tasks/logic';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/providers/ThemeProvider';
import { radius, spacing } from '@/theme/colors';

function Stat({
  label,
  value,
  icon,
  tone,
  onPress,
}: {
  label: string;
  value: number;
  icon: keyof typeof Ionicons.glyphMap;
  tone?: 'danger';
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const fg = tone === 'danger' && value > 0 ? colors.danger : colors.text;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      style={{
        width: '48%',
        backgroundColor: colors.surface,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: radius.lg,
        padding: spacing.lg,
        marginBottom: spacing.md,
      }}
    >
      <Ionicons name={icon} size={22} color={tone === 'danger' && value > 0 ? colors.danger : colors.primary} />
      <Text style={{ color: fg, fontSize: 32, fontWeight: '800', marginTop: 6 }}>{value}</Text>
      <Text style={{ color: colors.textMuted, fontSize: 13, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

export default function HomeScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { profile, isAdmin } = useAuth();
  const tasks = useTasks();
  const dir = useDirectory();
  const me = profile?.id ?? '';
  const firstName = profile?.full_name.split(' ')[0] || 'there';

  const reopen = useReopenRequests();
  const notifications = useNotifications();
  const update = useUpdateCheck();
  const unread = unreadCount(notifications.data);
  const list = tasks.data ?? [];
  const counts = dashboardCounts(list, me);
  const upcoming = upcomingFor(list, me);
  const extras = buildExtras(list);
  const refreshing = tasks.isRefetching;
  const refresh = () => {
    void tasks.refetch();
    void dir.refetch();
    void notifications.refetch();
  };

  const openTasks = (scope: string) => router.push({ pathname: '/tasks', params: { scope } });

  return (
    <View style={{ flex: 1 }}>
      <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Title>Hello, {firstName}</Title>
          </View>
          <Pressable
            onPress={() => router.push('/notifications')}
            accessibilityRole="button"
            accessibilityLabel={unread ? `Notifications, ${unread} unread` : 'Notifications'}
            hitSlop={8}
            style={{ marginRight: 12 }}
          >
            <Ionicons name={unread ? 'notifications' : 'notifications-outline'} size={26} color={colors.text} />
            {unread > 0 ? (
              <View style={{ position: 'absolute', top: -4, right: -6, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
                <Text style={{ color: colors.surface, fontSize: 11, fontWeight: '800' }}>{unread > 9 ? '9+' : unread}</Text>
              </View>
            ) : null}
          </Pressable>
          <Pill label={isAdmin ? 'Admin' : 'Member'} tone="accent" />
        </View>
        <Body>Here is where your work stands today.</Body>

        {update.data ? (
          <Pressable
            onPress={() => void Linking.openURL(update.data!.url)}
            accessibilityRole="button"
            style={{ backgroundColor: colors.accentSoft, borderColor: colors.accent, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 12 }}
          >
            <Text style={{ color: colors.text, fontWeight: '700' }}>A new version of TaskNest is ready (build {update.data.build})</Text>
            <Text style={{ color: colors.link, fontWeight: '700', marginTop: 2 }}>Tap to download, then open the file to update</Text>
          </Pressable>
        ) : null}
        {tasks.isError ? <Banner kind="error">Could not load tasks. Pull down to retry.</Banner> : null}

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <Stat label="My open tasks" value={counts.myOpen} icon="list" onPress={() => openTasks('mine')} />
          <Stat label="Overdue" value={counts.overdue} icon="alert-circle" tone="danger" onPress={() => openTasks('overdue')} />
          <Stat label="To review" value={counts.toReview} icon="eye" onPress={() => openTasks('review')} />
          <Stat label="Due in 7 days" value={counts.dueThisWeek} icon="calendar" onPress={() => openTasks('mine')} />
          {isAdmin ? (
            <Stat label="Reopen requests" value={reopen.data?.length ?? 0} icon="lock-open" onPress={() => openTasks('reopen')} />
          ) : null}
        </View>

        <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700', marginBottom: spacing.sm }}>Upcoming deadlines</Text>
        {upcoming.length === 0 ? (
          <Card>
            <EmptyState
              icon="sparkles-outline"
              title={list.length === 0 ? 'No tasks yet' : 'Nothing due soon'}
              hint={list.length === 0 ? 'Tap + to create your first task.' : 'Tasks assigned to you with a due date will show up here.'}
            />
          </Card>
        ) : (
          upcoming.map((t) => (
            <TaskCard
              key={t.id}
              task={t}
              {...extras(t)}
              nameOf={dir.nameOf}
              onPress={() => router.push({ pathname: '/task/[id]', params: { id: t.id } })}
            />
          ))
        )}
        <View style={{ height: 80 }} />
      </Screen>
      <Fab label="New task" onPress={() => router.push('/task/new')} />
    </View>
  );
}
