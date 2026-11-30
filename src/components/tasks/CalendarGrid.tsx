import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';

import { MONTH_NAMES, WEEKDAY_INITIALS, monthGrid, todayISO } from '@/lib/dates';
import { useTheme } from '@/providers/ThemeProvider';
import { radius, spacing } from '@/theme/colors';

export type DayMark = { count: number; overdue: boolean };

type Props = {
  year: number;
  month: number;
  onMonthChange: (delta: number) => void;
  selected?: string | null;
  marks?: Record<string, DayMark>;
  onSelect: (date: string) => void;
};

export function CalendarGrid({ year, month, onMonthChange, selected, marks = {}, onSelect }: Props) {
  const { colors } = useTheme();
  const today = todayISO();
  const weeks = monthGrid(year, month);
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm }}>
        <Pressable onPress={() => onMonthChange(-1)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Previous month">
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>
        <Text style={{ color: colors.text, fontSize: 17, fontWeight: '700' }}>
          {MONTH_NAMES[month]} {year}
        </Text>
        <Pressable onPress={() => onMonthChange(1)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Next month">
          <Ionicons name="chevron-forward" size={24} color={colors.text} />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {WEEKDAY_INITIALS.map((w, i) => (
          <Text key={i} style={{ flex: 1, textAlign: 'center', color: colors.textMuted, fontSize: 12, fontWeight: '700', paddingVertical: 6 }}>
            {w}
          </Text>
        ))}
      </View>
      {weeks.map((week, wi) => (
        <View key={wi} style={{ flexDirection: 'row' }}>
          {week.map((cell) => {
            const mark = marks[cell.date];
            const isSelected = selected === cell.date;
            const isToday = cell.date === today;
            return (
              <Pressable
                key={cell.date}
                onPress={() => onSelect(cell.date)}
                accessibilityRole="button"
                accessibilityLabel={`${cell.date}${mark ? `, ${mark.count} tasks` : ''}`}
                accessibilityState={{ selected: isSelected }}
                style={{ flex: 1, height: 48, alignItems: 'center', justifyContent: 'center' }}
              >
                <View
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: radius.pill,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: isSelected ? colors.primary : 'transparent',
                    borderWidth: isToday && !isSelected ? 1.5 : 0,
                    borderColor: colors.primary,
                  }}
                >
                  <Text
                    style={{
                      color: isSelected ? colors.onPrimary : cell.inMonth ? colors.text : colors.placeholder,
                      fontWeight: isToday || isSelected ? '700' : '500',
                      fontSize: 15,
                    }}
                  >
                    {Number(cell.date.slice(8))}
                  </Text>
                  {mark ? (
                    <View
                      style={{
                        position: 'absolute',
                        bottom: 3,
                        width: 5,
                        height: 5,
                        borderRadius: 3,
                        backgroundColor: isSelected ? colors.onPrimary : mark.overdue ? colors.danger : colors.accent,
                      }}
                    />
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
