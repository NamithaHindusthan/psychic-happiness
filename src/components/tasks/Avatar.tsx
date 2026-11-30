import { Text, View } from 'react-native';

import { initials } from '@/features/tasks/logic';

// Fixed soft backgrounds with dark text: readable in light and dark mode alike.
const BACKGROUNDS = ['#F7C6D3', '#E9D5F2', '#FBE3B8', '#CDE9D6', '#CFE3F5', '#F5D2C2'];

function hash(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i += 1) h = (h * 31 + value.charCodeAt(i)) >>> 0;
  return h;
}

export function Avatar({ name, id, size = 28 }: { name: string; id: string; size?: number }) {
  return (
    <View
      accessibilityLabel={name}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: BACKGROUNDS[hash(id) % BACKGROUNDS.length],
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: '#2B1727', fontSize: size * 0.4, fontWeight: '700' }}>{initials(name)}</Text>
    </View>
  );
}

export function AvatarStack({
  people,
  size = 26,
  max = 3,
}: {
  people: { id: string; name: string }[];
  size?: number;
  max?: number;
}) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {shown.map((p, i) => (
        <View key={p.id} style={{ marginLeft: i === 0 ? 0 : -8 }}>
          <Avatar id={p.id} name={p.name} size={size} />
        </View>
      ))}
      {extra > 0 ? (
        <View
          style={{
            marginLeft: -8,
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: '#E4D3DB',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ color: '#2B1727', fontSize: size * 0.38, fontWeight: '700' }}>+{extra}</Text>
        </View>
      ) : null}
    </View>
  );
}
