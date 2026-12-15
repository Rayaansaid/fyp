import { ActivityIndicator, Text, View } from 'react-native';

import type { Meeting } from '@/lib/types';
import { Card, colors, Icon, type IconName } from './ui';

const STEPS: { key: string; label: string; icon: IconName }[] = [
  { key: 'queued', label: 'Queued', icon: 'cloud-upload-outline' },
  { key: 'transcribing', label: 'Transcribe', icon: 'mic-outline' },
  { key: 'summarising', label: 'Summarise', icon: 'sparkles-outline' },
  { key: 'ready', label: 'Ready', icon: 'checkmark-done-outline' },
];

export function ProcessingCard({ meeting }: { meeting: Meeting }) {
  const steps =
    meeting.source === 'audio'
      ? STEPS
      : meeting.source === 'link'
        ? STEPS.map((s) => (s.key === 'transcribing' ? { ...s, label: 'Fetch', icon: 'link-outline' as IconName } : s))
        : STEPS.filter((s) => s.key !== 'transcribing');
  const current = steps.findIndex((s) => s.key === meeting.status);

  return (
    <Card className="mt-4">
      <View className="flex-row items-center gap-3">
        <ActivityIndicator color={colors.brand} />
        <View className="flex-1">
          <Text className="text-base font-semibold text-slate-900">Processing your meeting</Text>
          <Text className="mt-0.5 text-sm text-slate-500">{meeting.stage_detail ?? 'Waiting for the worker to pick this up…'}</Text>
        </View>
      </View>
      <View className="mt-5 flex-row items-center">
        {steps.map((s, i) => {
          const done = i < current;
          const active = i === current;
          return (
            <View key={s.key} className="flex-1 flex-row items-center">
              <View className="items-center">
                <View
                  className={`h-9 w-9 items-center justify-center rounded-full ${done ? 'bg-emerald-500' : active ? 'bg-brand-600' : 'bg-slate-100'}`}
                >
                  <Icon name={done ? 'checkmark' : s.icon} size={17} color={done || active ? colors.white : colors.faint} />
                </View>
                <Text className={`mt-1.5 text-xs ${active ? 'font-semibold text-brand-700' : 'text-slate-500'}`}>{s.label}</Text>
              </View>
              {i < steps.length - 1 && <View className={`mx-1 mb-5 h-0.5 flex-1 ${done ? 'bg-emerald-400' : 'bg-slate-200'}`} />}
            </View>
          );
        })}
      </View>
      {meeting.source !== 'transcript' && (
        <Text className="mt-4 text-xs leading-5 text-slate-500">
          {meeting.source === 'link'
            ? 'Links are fetched by our server. Fathom transcripts are used as-is; audio/video files are transcribed on our own Whisper server.'
            : 'Audio is transcribed on our own Whisper server — recordings are never sent to a third-party transcription service.'}
        </Text>
      )}
    </Card>
  );
}
