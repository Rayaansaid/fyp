import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { initials } from '@/components/OwnerPicker';
import { Button, Card, colors, Container, Icon, Logo, type IconName } from '@/components/ui';
import { accountStats } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { confirmAsync } from '@/lib/format';
import { useLoadOnFocus } from '@/lib/hooks';
import { useInstallPrompt } from '@/lib/pwa';
import { supabase } from '@/lib/supabase';

function Stat({ value, label, icon }: { value: number; label: string; icon: IconName }) {
  return (
    <Card className="flex-1 items-start">
      <Icon name={icon} size={18} color={colors.brand} />
      <Text className="mt-2 text-2xl font-bold text-slate-900">{value}</Text>
      <Text className="text-xs text-slate-500">{label}</Text>
    </Card>
  );
}

export default function AccountScreen() {
  const { session } = useAuth();
  const [stats, setStats] = useState({ meetings: 0, openActions: 0, doneActions: 0, names: 0 });
  const email = session?.user.email ?? '';

  const loadStats = useCallback(() => {
    accountStats().then(setStats).catch(() => {});
  }, []);
  useLoadOnFocus(loadStats);

  const install = useInstallPrompt();

  const signOut = async () => {
    if (await confirmAsync('Sign out?', 'You can sign back in at any time.', 'Sign out')) await supabase.auth.signOut();
  };

  return (
    <ScrollView contentContainerClassName="pb-16 pt-2">
      <Container>
        <Card className="flex-row items-center gap-4">
          <View className="h-14 w-14 items-center justify-center rounded-full bg-brand-600">
            <Text className="text-lg font-bold text-white">{initials(email.split('@')[0]?.replace(/[._-]+/g, ' ') ?? '?')}</Text>
          </View>
          <View className="flex-1">
            <Text className="text-base font-semibold text-slate-900" numberOfLines={1}>
              {email}
            </Text>
            {session?.user.created_at && (
              <Text className="text-sm text-slate-500">Member since {new Date(session.user.created_at).toLocaleDateString()}</Text>
            )}
          </View>
        </Card>

        <View className="mt-4 flex-row gap-3">
          <Stat value={stats.meetings} label="Meetings" icon="albums-outline" />
          <Stat value={stats.openActions} label="Open actions" icon="ellipse-outline" />
          <Stat value={stats.doneActions} label="Completed" icon="checkmark-circle-outline" />
        </View>

        <Pressable
          onPress={() => router.push('/names')}
          accessibilityRole="button"
          accessibilityLabel="Name list"
          className="mt-4 flex-row items-center gap-3.5 rounded-2xl border border-slate-200 bg-white p-4 active:bg-slate-50"
        >
          <View className="h-11 w-11 items-center justify-center rounded-xl bg-brand-50">
            <Icon name="people" size={22} color={colors.brand} />
          </View>
          <View className="flex-1">
            <Text className="text-base font-semibold text-slate-900">Name list</Text>
            <Text className="mt-0.5 text-sm leading-5 text-slate-500">
              {stats.names
                ? `${stats.names} ${stats.names === 1 ? 'name' : 'names'} spelled correctly in every meeting`
                : 'Teach Minutely the names that come up in your meetings'}
            </Text>
          </View>
          <Icon name="chevron-forward" size={18} color={colors.faint} />
        </Pressable>

        {install && (
          <Card className="mt-4 flex-row items-center gap-3.5">
            <Logo size={44} />
            <View className="flex-1">
              <Text className="text-base font-semibold text-slate-900">Install Minutely</Text>
              <Text className="mt-0.5 text-sm leading-5 text-slate-500">Opens in its own window from your home screen or desktop.</Text>
            </View>
            <Button title="Install" size="sm" icon="download-outline" onPress={install} />
          </Card>
        )}

        <Button title="Sign out" variant="danger" icon="log-out-outline" onPress={signOut} className="mt-6" />
        <Text className="mt-6 text-center text-xs text-slate-400">Minutely 1.0 · AI meeting summarisation with action item extraction</Text>
      </Container>
    </ScrollView>
  );
}
