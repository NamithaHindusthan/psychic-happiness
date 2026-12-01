import { useState } from 'react';
import { Text, View } from 'react-native';

import { Banner, Button } from '@/components/ui';
import { signInWithGoogle } from '@/features/auth/api';
import { useTheme } from '@/providers/ThemeProvider';

/** "Continue with Google". Works for invited emails only. A cancelled attempt shows nothing. */
export function GoogleButton() {
  const { colors } = useTheme();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onPress = async () => {
    setError(null);
    setLoading(true);
    const result = await signInWithGoogle();
    setLoading(false);
    if (!result.ok) setError(result.message);
  };

  return (
    <View style={{ marginTop: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>or</Text>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
      </View>
      {error ? <Banner kind="error">{error}</Banner> : null}
      <Button title="Continue with Google" variant="secondary" onPress={() => void onPress()} loading={loading} />
      <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: 'center', marginTop: 6 }}>
        Only works with the email you were invited with.
      </Text>
    </View>
  );
}
