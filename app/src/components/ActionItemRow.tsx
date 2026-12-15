import { Link } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { updateActionItem } from '@/lib/api';
import { formatRelativeDay, notify } from '@/lib/format';
import type { ActionItem } from '@/lib/types';
import { OwnerPicker } from './OwnerPicker';
import { Checkbox, Chip } from './ui';

export function ActionItemRow({
  item,
  attendees,
  meeting,
  onChanged,
}: {
  item: ActionItem;
  attendees: string[];
  /** Show which meeting this came from (cross-meeting list). */
  meeting?: { id: string; title: string; meeting_date: string } | null;
  onChanged: (patch: Partial<ActionItem>) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [showQuote, setShowQuote] = useState(false);

  const save = async (patch: Partial<Pick<ActionItem, 'done' | 'owner'>>) => {
    onChanged(patch); // optimistic
    try {
      await updateActionItem(item.id, patch);
    } catch (e) {
      onChanged({ done: item.done, owner: item.owner }); // roll back
      notify('Could not save', (e as Error).message);
    }
  };

  // The model's spelling differed from the attendee list and was snapped to it.
  const ownerCorrected = !!item.owner && !!item.owner_raw && item.owner_raw !== item.owner && attendees.includes(item.owner);

  return (
    <View className="flex-row gap-3 border-b border-slate-100 py-3.5 last:border-b-0">
      <View className="pt-0.5">
        <Checkbox checked={item.done} onPress={() => save({ done: !item.done })} label={item.description} />
      </View>
      <View className="flex-1">
        <Pressable onPress={() => item.source_quote && setShowQuote((s) => !s)}>
          <Text className={`text-[15px] leading-6 ${item.done ? 'text-slate-400 line-through' : 'text-slate-900'}`}>{item.description}</Text>
        </Pressable>
        <View className="mt-2 flex-row flex-wrap items-center gap-1.5">
          <Chip
            label={item.owner ?? 'Unassigned'}
            icon={item.owner ? 'person' : 'person-add-outline'}
            tone={item.owner ? 'brand' : 'neutral'}
            onPress={() => setPicking(true)}
          />
          {item.due && <Chip label={item.due} icon="calendar-outline" tone="warning" />}
          {ownerCorrected && <Chip label={`heard “${item.owner_raw}”`} icon="sparkles-outline" />}
          {meeting && (
            <Link href={`/meeting/${meeting.id}`} asChild>
              <Pressable>
                <Text className="text-xs text-slate-500 underline">
                  {meeting.title} · {formatRelativeDay(meeting.meeting_date)}
                </Text>
              </Pressable>
            </Link>
          )}
        </View>
        {showQuote && item.source_quote && (
          <View className="mt-2 rounded-lg border-l-2 border-brand-200 bg-slate-50 px-3 py-2">
            <Text className="text-sm italic leading-5 text-slate-600">“{item.source_quote}”</Text>
          </View>
        )}
      </View>
      <OwnerPicker
        visible={picking}
        attendees={attendees}
        current={item.owner}
        onClose={() => setPicking(false)}
        onSelect={(owner) => {
          setPicking(false);
          if (owner !== item.owner) save({ owner });
        }}
      />
    </View>
  );
}
