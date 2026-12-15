import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, Text, View } from 'react-native';

import { colors, Logo } from './ui';

/** Left-hand navigation that replaces the bottom tab bar on wide (desktop / tablet landscape) screens. */
export function Sidebar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  return (
    <View style={{ paddingTop: insets.top + 20 }} className="w-60 border-r border-slate-200 bg-white px-3 pb-5">
      <View className="mb-7 flex-row items-center gap-2.5 px-3">
        <Logo size={34} />
        <Text className="text-lg font-bold tracking-tight text-slate-900">Minutely</Text>
      </View>
      {state.routes.map((route, index) => {
        const { options } = descriptors[route.key];
        const focused = index === state.index;
        const color = focused ? colors.brand : colors.muted;
        const onPress = () => {
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        };
        return (
          <Pressable
            key={route.key}
            onPress={onPress}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            className={`mb-1 flex-row items-center gap-3 rounded-xl px-3 py-2.5 ${focused ? 'bg-brand-50' : 'hover:bg-slate-50 active:bg-slate-100'}`}
          >
            {options.tabBarIcon?.({ focused, color, size: 20 })}
            <Text className={`text-[15px] font-medium ${focused ? 'text-brand-700' : 'text-slate-600'}`}>{options.title ?? route.name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
