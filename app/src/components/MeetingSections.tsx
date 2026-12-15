import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';

import { formatTimestamp } from '@/lib/format';
import type { NameCorrection, Segment, Summary } from '@/lib/types';
import { AttendeeInput } from './AttendeeInput';
import { initials, OwnerPicker } from './OwnerPicker';
import { Button, Card, Chip, colors, Field, Icon, SectionTitle } from './ui';

export function SummaryView({ summary }: { summary: Summary }) {
  return (
    <View>
      <SectionTitle icon="reader-outline">Overview</SectionTitle>
      <Card>
        <Text className="text-[15px] leading-6 text-slate-800">{summary.overview}</Text>
      </Card>

      {summary.decisions.length > 0 && (
        <>
          <SectionTitle icon="flag-outline">Decisions</SectionTitle>
          <Card className="gap-3">
            {summary.decisions.map((d, i) => (
              <View key={i} className="flex-row gap-3">
                <View className="mt-0.5 h-5 w-5 items-center justify-center rounded-full bg-emerald-100">
                  <Icon name="checkmark" size={12} color={colors.success} />
                </View>
                <View className="flex-1">
                  <Text className="text-[15px] leading-6 text-slate-900">{d.text}</Text>
                  {d.quote && <Text className="mt-1 text-sm italic leading-5 text-slate-500">“{d.quote}”</Text>}
                </View>
              </View>
            ))}
          </Card>
        </>
      )}

      {summary.key_points.length > 0 && (
        <>
          <SectionTitle icon="bulb-outline">Key points</SectionTitle>
          <Card className="gap-2.5">
            {summary.key_points.map((p, i) => (
              <View key={i} className="flex-row gap-3">
                <View className="mt-2.5 h-1.5 w-1.5 rounded-full bg-brand-500" />
                <Text className="flex-1 text-[15px] leading-6 text-slate-800">{p}</Text>
              </View>
            ))}
          </Card>
        </>
      )}

      {summary.topics.length > 0 && (
        <>
          <SectionTitle icon="list-outline">Topics discussed</SectionTitle>
          <Card className="gap-4">
            {summary.topics.map((t, i) => (
              <View key={i} className="flex-row gap-3">
                <Text className="w-5 text-sm font-semibold text-brand-600">{i + 1}</Text>
                <View className="flex-1">
                  <Text className="text-[15px] font-semibold text-slate-900">{t.title}</Text>
                  {!!t.summary && <Text className="mt-0.5 text-sm leading-5 text-slate-600">{t.summary}</Text>}
                </View>
              </View>
            ))}
          </Card>
        </>
      )}
    </View>
  );
}

/** Shows the automatic name matching so users can see what was changed and why. */
export function NameCorrectionsBanner({ corrections }: { corrections: NameCorrection[] }) {
  if (!corrections.length) return null;
  return (
    <View className="mt-4 flex-row gap-3 rounded-2xl border border-brand-100 bg-brand-50 p-3.5">
      <Icon name="sparkles" size={16} color={colors.brand} />
      <View className="flex-1">
        <Text className="text-sm font-semibold text-brand-900">Names matched to your attendee list</Text>
        <View className="mt-2 flex-row flex-wrap gap-1.5">
          {corrections.map((c) => (
            <View key={`${c.from}>${c.to}`} className="flex-row items-center gap-1 rounded-full bg-white px-2.5 py-1">
              <Text className="text-xs text-slate-400 line-through">{c.from}</Text>
              <Icon name="arrow-forward" size={11} color={colors.faint} />
              <Text className="text-xs font-semibold text-brand-700">{c.to}</Text>
              <Text className="text-xs text-slate-400">×{c.count}</Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

export function TranscriptView({
  segments,
  speakerMap,
  attendees,
  onAssignSpeaker,
}: {
  segments: Segment[];
  speakerMap: Record<string, string>;
  attendees: string[];
  onAssignSpeaker: (label: string, name: string | null) => void;
}) {
  const [picking, setPicking] = useState<string | null>(null);
  const labels = [...new Set(segments.map((s) => s.speaker).filter((s): s is string => !!s))];
  const display = (label?: string) => (label ? (speakerMap[label] ?? label) : null);

  return (
    <View>
      {labels.length > 0 && (
        <>
          <SectionTitle icon="people-outline">Speakers</SectionTitle>
          <Card className="gap-2.5">
            {labels.map((label) => {
              const name = speakerMap[label];
              return (
                <View key={label} className="flex-row items-center justify-between gap-3">
                  <Text className="flex-1 text-sm text-slate-500" numberOfLines={1}>
                    {label}
                  </Text>
                  <Icon name="arrow-forward" size={13} color={colors.faint} />
                  <View className="flex-1 items-end">
                    <Chip
                      label={name ?? 'Who is this?'}
                      icon={name ? 'person' : 'help-circle-outline'}
                      tone={name ? 'brand' : 'neutral'}
                      onPress={() => setPicking(label)}
                    />
                  </View>
                </View>
              );
            })}
          </Card>
        </>
      )}

      <SectionTitle icon="chatbubbles-outline">Transcript</SectionTitle>
      <Card className="gap-4">
        {segments.map((s, i) => {
          const who = display(s.speaker);
          return (
            <View key={i} className="flex-row gap-3">
              {who ? (
                <View className="h-8 w-8 items-center justify-center rounded-full bg-brand-100">
                  <Text className="text-[11px] font-bold text-brand-700">{initials(who)}</Text>
                </View>
              ) : null}
              <View className="flex-1">
                <View className="flex-row items-baseline gap-2">
                  {who && <Text className="text-sm font-semibold text-slate-900">{who}</Text>}
                  {s.start !== undefined && <Text className="text-xs tabular-nums text-slate-400">{formatTimestamp(s.start)}</Text>}
                </View>
                <Text selectable className="mt-0.5 text-[15px] leading-6 text-slate-700">
                  {s.text}
                </Text>
              </View>
            </View>
          );
        })}
      </Card>

      <OwnerPicker
        visible={!!picking}
        title={`Who is “${picking}”?`}
        attendees={attendees}
        current={picking ? (speakerMap[picking] ?? null) : null}
        onClose={() => setPicking(null)}
        onSelect={(name) => {
          if (picking) onAssignSpeaker(picking, name);
          setPicking(null);
        }}
      />
    </View>
  );
}

export function EditMeetingModal({
  visible,
  title,
  attendees,
  suggestions,
  onClose,
  onSave,
}: {
  visible: boolean;
  title: string;
  attendees: string[];
  suggestions: string[];
  onClose: () => void;
  onSave: (v: { title: string; attendees: string[]; rerun: boolean }) => Promise<void>;
}) {
  const [t, setT] = useState(title);
  const [a, setA] = useState(attendees);
  const [busy, setBusy] = useState(false);
  const attendeesChanged = a.join('|') !== attendees.join('|');

  const save = async (rerun: boolean) => {
    setBusy(true);
    try {
      await onSave({ title: t.trim() || title, attendees: a, rerun });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} onShow={() => (setT(title), setA(attendees))}>
      <Pressable className="flex-1 items-center justify-end bg-black/40 sm:justify-center" onPress={onClose}>
        <Pressable className="w-full max-w-lg rounded-t-3xl bg-white p-5 sm:rounded-3xl" onPress={(e) => e.stopPropagation()}>
          <ScrollView keyboardShouldPersistTaps="handled">
            <View className="mb-4 flex-row items-center justify-between">
              <Text className="text-lg font-semibold text-slate-900">Edit meeting</Text>
              <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close">
                <Icon name="close" size={22} />
              </Pressable>
            </View>
            <Field label="Title" value={t} onChangeText={setT} maxLength={200} className="mb-4" />
            <Text className="mb-1.5 text-sm font-medium text-slate-700">Attendees</Text>
            <AttendeeInput value={a} onChange={setA} suggestions={suggestions} />
            {attendeesChanged && (
              <Text className="mt-2 text-xs leading-5 text-slate-500">
                Re-running applies the new attendee list to names, speakers and owners. It regenerates the summary and action items, so any
                ticks you’ve made will be cleared.
              </Text>
            )}
            <View className="mt-5 gap-2">
              {attendeesChanged && <Button title="Save & re-run summary" icon="refresh" onPress={() => save(true)} loading={busy} />}
              <Button title="Save" variant={attendeesChanged ? 'secondary' : 'primary'} onPress={() => save(false)} loading={busy} />
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
