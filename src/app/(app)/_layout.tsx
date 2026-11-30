import { Stack } from 'expo-router';

import { useTheme } from '@/providers/ThemeProvider';

export default function AppStackLayout() {
  const { colors } = useTheme();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="task/[id]" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="task/new" options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="projects" options={{ animation: 'slide_from_right' }} />
    </Stack>
  );
}
