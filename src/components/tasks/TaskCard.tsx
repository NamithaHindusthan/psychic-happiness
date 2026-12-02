import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';

import { Pill } from '@/components/ui';
import { assignersOf, isOverdue } from '@/features/tasks/logic';
import { PRIORITY_LABEL, STATUS_LABEL, type Task } from '@/features/tasks/types';
import { formatDay, timeAgo } from '@/lib/dates';
import { useTheme } from '@/providers/ThemeProvider';
import { radius, spacing } from '@/theme/colors';

import { AvatarStack } from './Avatar';

type Props = {
  task: Task;
  parentTitle?: string;
  progress?: { done: number; total: number };
  nameOf: (id: string) => string;
  onPress?: () => void;
  onLongPress?: (e: { nativeEvent: { pageX: number; pageY: number } }) => void;
  showStatus?: boolean;
};

export function TaskCard({ task, parentTitle, progress, nameOf, onPress, onLongPress, showStatus = true }: Props) {
  const { colors } = useTheme();
  const overdue = isOverdue(task);
  const priorityTone = task.priority === 'urgent' ? 'danger' : task.priority === 'high' ? 'accent' : 'neutral';
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={`${task.title}, ${STATUS_LABEL[task.status]}`}
      style={({ pressed }) => ({
        backgroundColor: colors.surface,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: radius.lg,
        padding: spacing.md + 2,
        marginBottom: spacing.sm + 2,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      {parentTitle ? (
        <Text numberOfLines={1} style={{ color: colors.textMuted, fontSize: 12, fontWeight: '600', marginBottom: 6 }}>
          Subtask of {parentTitle}
        </Text>
      ) : null}
      <Text
        numberOfLines={2}
        style={{
          color: colors.text,
          fontSize: 15,
          fontWeight: '700',
          lineHeight: 21,
          textDecorationLine: task.status === 'done' ? 'line-through' : 'none',
        }}
      >
        {task.title}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        {showStatus ? <Pill label={STATUS_LABEL[task.status]} tone={task.status === 'done' ? 'success' : task.status === 'in_review' ? 'accent' : 'neutral'} /> : null}
        {task.priority !== 'medium' ? <Pill label={PRIORITY_LABEL[task.priority]} tone={priorityTone} /> : null}
        {task.labels.slice(0, 2).map((l) => (
          <Pill key={l} label={l} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          {task.due_date ? (
            <>
              <Ionicons name={overdue ? 'alert-circle' : 'calendar-outline'} size={15} color={overdue ? colors.danger : colors.textMuted} />
              <Text style={{ color: overdue ? colors.danger : colors.textMuted, fontSize: 13, fontWeight: overdue ? '700' : '500' }}>
                {formatDay(task.due_date)}
              </Text>
            </>
          ) : null}
        </View>
        <AvatarStack people={task.assignee_ids.map((id) => ({ id, name: nameOf(id) }))} />
      </View>
      {progress ? (
        <Text style={{ color: colors.link, fontSize: 12, fontWeight: '700', marginTop: 8 }}>
          Subtasks {progress.done}/{progress.total} done
        </Text>
      ) : null}
      <Text numberOfLines={1} style={{ color: colors.textMuted, fontSize: 12, marginTop: 8 }}>
        {metaLine(task, nameOf)}
      </Text>
    </Pressable>
  );
}

/** "From Mia · updated 2 h ago by Zed" */
export function metaLine(task: Task, nameOf: (id: string) => string): string {
  const parts: string[] = [];
  const from = assignersOf(task).map((id) => nameOf(id)).filter(Boolean);
  if (from.length) parts.push(`From ${from.slice(0, 2).join(', ')}`);
  const by = task.updated_by ? nameOf(task.updated_by) : '';
  parts.push(`updated ${timeAgo(task.updated_at)}${by ? ` by ${by}` : ''}`);
  return parts.join(' · ');
}
