import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router/js-tabs';
import type { ComponentProps } from 'react';
import { Platform, useWindowDimensions, type ColorValue } from 'react-native';

import { ScreenHeader } from '@/components/ScreenHeader';
import { Sidebar } from '@/components/Sidebar';
import { colors } from '@/components/ui';

/** From this width the bottom tab bar becomes a sidebar (desktop browsers, tablets in landscape). */
const SIDEBAR_MIN_WIDTH = 900;

type IconName = ComponentProps<typeof Ionicons>['name'];

function TabIcon({ name, color, size }: { name: IconName; color: ColorValue; size: number }) {
  return <Ionicons name={name} size={size} color={color as string} />;
}

const icon = (name: IconName) => {
  const render = ({ color, size }: { color: ColorValue; size: number }) => <TabIcon name={name} color={color} size={size} />;
  render.displayName = `TabIcon(${name})`;
  return render;
};

export default function TabsLayout() {
  const wide = useWindowDimensions().width >= SIDEBAR_MIN_WIDTH;
  return (
    <Tabs
      tabBar={wide ? (props) => <Sidebar {...props} /> : undefined}
      screenOptions={{
        tabBarPosition: wide ? 'left' : 'bottom',
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.faint,
        // On web the default bar is too short for icon + label and the label gets clipped.
        tabBarStyle: [{ borderTopColor: colors.border, backgroundColor: colors.white }, Platform.OS === 'web' && { height: 64 }],
        tabBarLabelStyle: { fontSize: 11, lineHeight: 14, fontWeight: '500' },
        header: ({ options }) => <ScreenHeader title={options.title} />,
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Meetings', tabBarIcon: icon('albums-outline') }} />
      <Tabs.Screen name="new" options={{ title: 'New meeting', tabBarLabel: 'New', tabBarIcon: icon('add-circle-outline') }} />
      <Tabs.Screen name="actions" options={{ title: 'Action items', tabBarLabel: 'Actions', tabBarIcon: icon('checkbox-outline') }} />
      <Tabs.Screen name="account" options={{ title: 'Account', tabBarIcon: icon('person-circle-outline') }} />
    </Tabs>
  );
}
