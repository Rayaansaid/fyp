import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { initials } from '@/components/OwnerPicker';
import { Button, Card, colors, Container, Icon, SectionTitle, type IconName } from '@/components/ui';
import { accountStats } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { confirmAsync } from '@/lib/format';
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

const PRIVACY: { icon: IconName; text: string }[] = [
  { icon: 'lock-closed-outline', text: 'Recordings are stored in your private storage. Only you can read them.' },
  { icon: 'mic-outline', text: 'Audio is transcribed on a self-hosted Whisper server. It is never sent to a third-party transcription service.' },
  { icon: 'sparkles-outline', text: 'The transcript text, not the audio, is sent to the DeepSeek API to produce the summary.' },
  { icon: 'trash-outline', text: 'Deleting a meeting removes its recording, transcript, summary and action items.' },
];

export default function AccountScreen() {
  const { session } = useAuth();
  const [stats, setStats] = useState({ meetings: 0, openActions: 0, doneActions: 0 });
  const email = session?.user.email ?? '';

  useFocusEffect(
    useCallback(() => {
      accountStats().then(setStats).catch(() => {});
    }, []),
  );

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

        <SectionTitle icon="shield-checkmark-outline">Your data</SectionTitle>
        <Card className="gap-3.5">
          {PRIVACY.map((p) => (
            <View key={p.icon} className="flex-row gap-3">
              <Icon name={p.icon} size={17} color={colors.muted} />
              <Text className="flex-1 text-sm leading-5 text-slate-600">{p.text}</Text>
            </View>
          ))}
        </Card>

        <Button title="Sign out" variant="danger" icon="log-out-outline" onPress={signOut} className="mt-6" />
        <Text className="mt-6 text-center text-xs text-slate-400">Minutely 1.0 · AI meeting summarisation with action item extraction</Text>
      </Container>
    </ScrollView>
  );
}
