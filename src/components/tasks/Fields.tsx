import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { Pill } from '@/components/ui';
import { useTheme } from '@/providers/ThemeProvider';
import { radius, spacing } from '@/theme/colors';

/** A tappable row showing a label and its current value, used for pickers. */
export function FieldRow({
  label,
  value,
  placeholder = 'Not set',
  icon,
  onPress,
  disabled,
  children,
}: {
  label: string;
  value?: string;
  placeholder?: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  disabled?: boolean;
  children?: React.ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value || placeholder}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 56,
        gap: spacing.md,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        opacity: disabled ? 0.6 : 1,
      }}
    >
      <Ionicons name={icon} size={20} color={colors.textMuted} />
      <View style={{ width: 92 }}>
        <Text style={{ color: colors.textMuted, fontSize: 13, fontWeight: '600' }}>{label}</Text>
      </View>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        {children ?? (
          <Text style={{ color: value ? colors.text : colors.placeholder, fontSize: 15, fontWeight: value ? '600' : '400' }} numberOfLines={2}>
            {value || placeholder}
          </Text>
        )}
      </View>
      {disabled ? null : <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />}
    </Pressable>
  );
}

export const normalizeLabel = (value: string): string => value.trim().replace(/\s+/g, ' ').slice(0, 24);

export function LabelsEditor({ labels, onChange }: { labels: string[]; onChange: (next: string[]) => void }) {
  const { colors } = useTheme();
  const [text, setText] = useState('');
  const add = () => {
    const label = normalizeLabel(text);
    setText('');
    if (!label || labels.some((l) => l.toLowerCase() === label.toLowerCase()) || labels.length >= 10) return;
    onChange([...labels, label]);
  };
  return (
    <View style={{ paddingVertical: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: 8 }}>
        <Ionicons name="pricetag-outline" size={20} color={colors.textMuted} />
        <Text style={{ color: colors.textMuted, fontSize: 13, fontWeight: '600' }}>Labels</Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: labels.length ? 8 : 0 }}>
        {labels.map((l) => (
          <Pressable key={l} onPress={() => onChange(labels.filter((x) => x !== l))} accessibilityRole="button" accessibilityLabel={`Remove label ${l}`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Pill label={l} tone="accent" />
              <Ionicons name="close" size={14} color={colors.textMuted} />
            </View>
          </Pressable>
        ))}
      </View>
      <View
        style={{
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
        <TextInput
          value={text}
          onChangeText={setText}
          onSubmitEditing={add}
          placeholder="Add a label and press enter"
          placeholderTextColor={colors.placeholder}
          accessibilityLabel="New label"
          style={{ flex: 1, color: colors.text, fontSize: 15, paddingVertical: 8 }}
          returnKeyType="done"
          maxLength={24}
        />
        <Pressable onPress={add} hitSlop={10} accessibilityRole="button" accessibilityLabel="Add label">
          <Ionicons name="add-circle" size={26} color={colors.primary} />
        </Pressable>
      </View>
    </View>
  );
}

export function MultilineField({
  label,
  value,
  onChangeText,
  onBlur,
  placeholder,
  minHeight = 110,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  minHeight?: number;
}) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ marginTop: spacing.md }}>
      <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600', marginBottom: 6 }}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          onBlur?.();
        }}
        placeholder={placeholder}
        placeholderTextColor={colors.placeholder}
        accessibilityLabel={label}
        multiline
        textAlignVertical="top"
        maxLength={10000}
        style={{
          minHeight,
          color: colors.text,
          fontSize: 15,
          lineHeight: 22,
          backgroundColor: colors.inputBackground,
          borderColor: focused ? colors.primary : colors.border,
          borderWidth: focused ? 2 : 1,
          borderRadius: radius.md,
          padding: spacing.md,
        }}
      />
    </View>
  );
}
