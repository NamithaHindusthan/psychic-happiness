import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/ui';
import { unreadCount, useMarkRead, useNotifications, type AppNotification } from '@/features/notifications/api';
import { timeAgo } from '@/lib/dates';
import { useTheme } from '@/providers/ThemeProvider';
import { fonts, radius, spacing } from '@/theme/colors';

const ICON: Record<string, keyof typeof Ionicons.glyphMap> = {
  assigned: 'person-add-outline',
  review_requested: 'eye-outline',
  review_approved: 'checkmark-circle-outline',
  review_feedback: 'arrow-undo-outline',
  comment: 'chatbubble-outline',
  due_soon: 'alarm-outline',
  reopen_requested: 'lock-open-outline',
  reopen_approved: 'lock-open-outline',
  reopen_denied: 'lock-closed-outline',
};

export default function NotificationsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const list = useNotifications();
  const mark = useMarkRead();
  const unread = unreadCount(list.data);

  const open = (n: AppNotification) => {
    if (!n.read_at) mark.mutate([n.id]);
    if (n.task_id) router.push({ pathname: '/task/[id]', params: { id: n.task_id } });
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top + spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg }}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10} style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Ionicons name="chevron-back" size={24} color={colors.link} />
          <Text style={{ color: colors.link, fontWeight: '700', fontSize: 16 }}>Back</Text>
        </Pressable>
        {unread > 0 ? (
          <Pressable onPress={() => mark.mutate('all')} accessibilityRole="button" hitSlop={10}>
            <Text style={{ color: colors.link, fontWeight: '700', fontSize: 15 }}>Mark all read</Text>
          </Pressable>
        ) : null}
      </View>
      <Text style={{ color: colors.text, fontSize: 28, fontWeight: '700', fontFamily: fonts.display, paddingHorizontal: spacing.lg, marginVertical: spacing.sm }}>
        Notifications
      </Text>
      <FlatList
        data={list.data ?? []}
        keyExtractor={(n) => n.id}
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: 40, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={colors.primary} />}
        ListEmptyComponent={
          <EmptyState
            icon="notifications-outline"
            title={list.isLoading ? 'Loading…' : 'Nothing yet'}
            hint={list.isError ? 'Could not load notifications. Pull down to retry.' : 'You will see assignments, reviews, comments and reminders here.'}
          />
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => open(item)}
            accessibilityRole="button"
            style={{
              flexDirection: 'row',
              gap: spacing.md,
              backgroundColor: item.read_at ? colors.surface : colors.accentSoft,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: radius.lg,
              padding: spacing.md,
              marginBottom: spacing.sm,
            }}
          >
            <Ionicons name={ICON[item.kind] ?? 'notifications-outline'} size={22} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: item.read_at ? '600' : '800', fontSize: 15 }}>{item.title}</Text>
              {item.body ? (
                <Text numberOfLines={3} style={{ color: colors.textMuted, fontSize: 14, marginTop: 2, lineHeight: 20 }}>
                  {item.body}
                </Text>
              ) : null}
              <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>{timeAgo(item.created_at)}</Text>
            </View>
          </Pressable>
        )}
      />
    </View>
  );
}
