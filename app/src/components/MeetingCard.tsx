import { Link } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { formatRelativeDay } from '@/lib/format';
import type { Meeting } from '@/lib/types';
import { colors, Icon, StatusBadge } from './ui';

export function MeetingCard({ meeting }: { meeting: Meeting }) {
  const extra = meeting.attendees.length > 3 ? ` +${meeting.attendees.length - 3}` : '';
  return (
    <Link href={`/meeting/${meeting.id}`} asChild>
      <Pressable className="mb-3 flex-row items-center gap-3.5 rounded-2xl border border-slate-200 bg-white p-4 active:bg-slate-50">
        <View className="h-11 w-11 items-center justify-center rounded-xl bg-brand-50">
          <Icon name={meeting.source === 'audio' ? 'mic' : meeting.source === 'link' ? 'link' : 'document-text'} size={20} color={colors.brand} />
        </View>
        <View className="flex-1">
          <Text className="text-base font-semibold text-slate-900" numberOfLines={1}>
            {meeting.title}
          </Text>
          <Text className="mt-0.5 text-sm text-slate-500" numberOfLines={1}>
            {formatRelativeDay(meeting.meeting_date)}
            {meeting.attendees.length ? ` · ${meeting.attendees.slice(0, 3).join(', ')}${extra}` : ''}
          </Text>
          {meeting.status !== 'ready' && (
            <View className="mt-2 flex-row">
              <StatusBadge status={meeting.status} />
            </View>
          )}
        </View>
        <Icon name="chevron-forward" size={18} color={colors.faint} />
      </Pressable>
    </Link>
  );
}
