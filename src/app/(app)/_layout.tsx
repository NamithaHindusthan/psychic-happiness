import { Stack } from 'expo-router';

import { PushSetup } from '@/components/PushSetup';
import { useTheme } from '@/providers/ThemeProvider';

export default function AppStackLayout() {
  const { colors } = useTheme();
  return (
    <>
    <PushSetup />
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="task/[id]" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="task/new" options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="projects" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="notifications" options={{ animation: 'slide_from_right' }} />
    </Stack>
    </>
  );
}
