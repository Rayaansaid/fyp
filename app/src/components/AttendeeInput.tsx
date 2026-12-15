import { useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { Chip, colors, Icon } from './ui';

/**
 * Attendee list editor. These names are the source of truth for name resolution: misheard
 * spellings in the transcript ("Ryan"), speaker labels and action-item owners are snapped to them.
 */
export function AttendeeInput({
  value,
  onChange,
  suggestions = [],
  detected = [],
}: {
  value: string[];
  onChange: (names: string[]) => void;
  /** Names from past meetings (autocomplete). */
  suggestions?: string[];
  /** Speaker names found in a pasted transcript. */
  detected?: string[];
}) {
  const [draft, setDraft] = useState('');
  const lower = useMemo(() => new Set(value.map((v) => v.toLowerCase())), [value]);

  const add = (raw: string) => {
    const names = raw
      .split(/[,;\n]/)
      .map((n) => n.replace(/\s+/g, ' ').trim())
      .filter((n) => n && !lower.has(n.toLowerCase()));
    if (names.length) onChange([...value, ...names]);
    setDraft('');
  };

  const q = draft.trim().toLowerCase();
  const matches = q ? suggestions.filter((s) => s.toLowerCase().includes(q) && !lower.has(s.toLowerCase())).slice(0, 5) : [];
  const newDetected = detected.filter((d) => !lower.has(d.toLowerCase()));

  return (
    <View>
      <View className="min-h-[52px] flex-row flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
        {value.map((name) => (
          <Chip key={name} label={name} tone="brand" icon="person" onRemove={() => onChange(value.filter((v) => v !== name))} />
        ))}
        <TextInput
          value={draft}
          onChangeText={(t) => (/[,;\n]$/.test(t) ? add(t) : setDraft(t))}
          onSubmitEditing={() => add(draft)}
          onBlur={() => draft.trim() && add(draft)}
          placeholder={value.length ? 'Add another…' : 'e.g. Rayaan Syed, Mustafa Othman'}
          placeholderTextColor={colors.faint}
          submitBehavior="submit"
          autoCapitalize="words"
          className="min-w-[160px] flex-1 py-1 text-base text-slate-900"
          accessibilityLabel="Add attendee"
        />
      </View>

      {matches.length > 0 && (
        <View className="mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {matches.map((m) => (
            <Pressable key={m} onPress={() => add(m)} className="flex-row items-center gap-2 px-3.5 py-2.5 active:bg-slate-50">
              <Icon name="time-outline" size={14} />
              <Text className="text-sm text-slate-700">{m}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {newDetected.length > 0 && (
        <View className="mt-2 flex-row flex-wrap items-center gap-2">
          <Text className="text-xs text-slate-500">Speakers found in transcript:</Text>
          {newDetected.map((d) => (
            <Chip key={d} label={d} icon="add" onPress={() => add(d)} />
          ))}
          {newDetected.length > 1 && (
            <Pressable onPress={() => onChange([...value, ...newDetected])}>
              <Text className="text-xs font-semibold text-brand-600">Add all</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}
