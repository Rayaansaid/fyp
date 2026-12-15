import { Stack } from 'expo-router';

import { ScreenHeader } from '@/components/ScreenHeader';
import { colors } from '@/components/ui';

export default function AppLayout() {
  return (
    <Stack
      screenOptions={{
        headerTintColor: colors.brand,
        headerTitleStyle: { color: colors.ink, fontWeight: '600' },
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.bg },
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="meeting/[id]" options={{ title: 'Meeting', header: () => <ScreenHeader back /> }} />
      <Stack.Screen name="names" options={{ title: 'Name list', header: () => <ScreenHeader back backLabel="Account" backTo="/account" /> }} />
    </Stack>
  );
}
