import { router, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useOnline } from '@/lib/pwa';
import { colors, Container, Icon } from './ui';

/**
 * Screen header used instead of the navigator's default one, so the title, back link and actions
 * line up with the centred content column on wide (desktop) screens as well as on phones.
 */
export function ScreenHeader({
  title,
  back,
  backLabel = 'Meetings',
  backTo = '/',
  right,
}: {
  title?: string;
  back?: boolean;
  /** Text of the back link, naming the screen it returns to. */
  backLabel?: string;
  /** Where the back link goes when there is no history (e.g. the page was opened directly). */
  backTo?: Href;
  right?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const goBack = () => (router.canGoBack() ? router.back() : router.replace(backTo));

  return (
    <View style={{ paddingTop: insets.top }} className="bg-slate-50">
      <Container className="min-h-14 flex-row items-center gap-2 pb-1 pt-3">
        {back && (
          <Pressable
            onPress={goBack}
            hitSlop={8}
            className="-ml-2 flex-row items-center rounded-lg py-1 pl-1 pr-2 active:bg-slate-200/60"
            accessibilityRole="button"
            accessibilityLabel={`Back to ${backLabel.toLowerCase()}`}
          >
            <Icon name="chevron-back" size={22} color={colors.brand} />
            <Text className="text-base font-medium text-brand-600">{backLabel}</Text>
          </Pressable>
        )}
        {title ? (
          <Text className="flex-1 text-2xl font-bold tracking-tight text-slate-900" numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
        ) : (
          <View className="flex-1" />
        )}
        {right}
      </Container>
      {!online && (
        <Container className="pb-1">
          <View className="flex-row items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
            <Icon name="cloud-offline-outline" size={16} color={colors.warning} />
            <Text className="flex-1 text-sm text-amber-800">You&apos;re offline. Minutely will refresh when the connection is back.</Text>
          </View>
        </Container>
      )}
    </View>
  );
}
