import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Button } from '@/components/ui';
import type { Profile } from '@/features/auth/types';
import { formatDay, shiftMonth, todayISO } from '@/lib/dates';
import { useTheme } from '@/providers/ThemeProvider';
import { spacing } from '@/theme/colors';

import { Avatar } from './Avatar';
import { CalendarGrid } from './CalendarGrid';
import { Sheet } from './Sheet';

function Row({
  selected,
  onPress,
  children,
  radio,
}: {
  selected: boolean;
  onPress: () => void;
  children: React.ReactNode;
  radio?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={radio ? 'radio' : 'checkbox'}
      accessibilityState={{ checked: selected }}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 52,
        gap: spacing.md,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      }}
    >
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>{children}</View>
      <Ionicons
        name={selected ? (radio ? 'radio-button-on' : 'checkbox') : radio ? 'radio-button-off' : 'square-outline'}
        size={24}
        color={selected ? colors.primary : colors.textMuted}
      />
    </Pressable>
  );
}

export function PersonPicker({
  visible,
  title,
  people,
  selected,
  multiple,
  allowNone,
  onClose,
  onChange,
}: {
  visible: boolean;
  title: string;
  people: Profile[];
  selected: string[];
  multiple: boolean;
  allowNone?: boolean;
  onClose: () => void;
  onChange: (ids: string[]) => void;
}) {
  const { colors } = useTheme();
  const toggle = (id: string) => {
    if (multiple) onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
    else {
      onChange([id]);
      onClose();
    }
  };
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      {allowNone ? (
        <Row radio selected={selected.length === 0} onPress={() => { onChange([]); onClose(); }}>
          <Text style={{ color: colors.text, fontSize: 16 }}>No one</Text>
        </Row>
      ) : null}
      {people.map((p) => (
        <Row key={p.id} radio={!multiple} selected={selected.includes(p.id)} onPress={() => toggle(p.id)}>
          <Avatar id={p.id} name={p.full_name || p.email} size={34} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600' }}>{p.full_name || p.email}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>{p.email}</Text>
          </View>
        </Row>
      ))}
    </Sheet>
  );
}

export type Option<T extends string> = { value: T; label: string; color?: string };

export function OptionPicker<T extends string>({
  visible,
  title,
  options,
  value,
  onClose,
  onChange,
}: {
  visible: boolean;
  title: string;
  options: Option<T>[];
  value: T | null;
  onClose: () => void;
  onChange: (v: T) => void;
}) {
  const { colors } = useTheme();
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      {options.map((o) => (
        <Row
          key={o.value}
          radio
          selected={o.value === value}
          onPress={() => {
            onChange(o.value);
            onClose();
          }}
        >
          {o.color ? <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: o.color }} /> : null}
          <Text style={{ color: colors.text, fontSize: 16 }}>{o.label}</Text>
        </Row>
      ))}
    </Sheet>
  );
}

export function DatePickerSheet({
  visible,
  title,
  value,
  min,
  max,
  onClose,
  onChange,
}: {
  visible: boolean;
  title: string;
  value: string | null;
  /** Earliest / latest allowed day (inclusive), as YYYY-MM-DD. */
  min?: string | null;
  max?: string | null;
  onClose: () => void;
  onChange: (date: string | null) => void;
}) {
  // The sheet's content is created fresh each time it opens, so the month starts at the chosen day.
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      <DateBody value={value} min={min} max={max} onClose={onClose} onChange={onChange} />
    </Sheet>
  );
}

function DateBody({
  value,
  min,
  max,
  onClose,
  onChange,
}: {
  value: string | null;
  min?: string | null;
  max?: string | null;
  onClose: () => void;
  onChange: (date: string | null) => void;
}) {
  const { colors } = useTheme();
  const [cursor, setCursor] = useState(() => {
    const base = value ?? todayISO();
    return { year: Number(base.slice(0, 4)), month: Number(base.slice(5, 7)) - 1 };
  });
  const [note, setNote] = useState<string | null>(null);

  const pick = (date: string) => {
    if (min && date < min) return setNote(`Pick a day on or after ${formatDay(min)}.`);
    if (max && date > max) return setNote(`Pick a day on or before ${formatDay(max)}.`);
    onChange(date);
    onClose();
  };

  return (
    <View>
      <CalendarGrid
        year={cursor.year}
        month={cursor.month}
        onMonthChange={(d) => setCursor((c) => shiftMonth(c.year, c.month, d))}
        selected={value}
        onSelect={pick}
      />
      {note ? <Text style={{ color: colors.danger, marginTop: spacing.sm }}>{note}</Text> : null}
      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
        <View style={{ flex: 1 }}>
          <Button title="Today" variant="secondary" onPress={() => pick(todayISO())} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Clear date" variant="secondary" onPress={() => { onChange(null); onClose(); }} />
        </View>
      </View>
    </View>
  );
}
