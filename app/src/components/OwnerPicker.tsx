import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';

import { Button, colors, Field, Icon } from './ui';

/** Bottom-sheet style picker: choose an attendee, "Unassigned", or type another name. */
export function OwnerPicker({
  visible,
  title = 'Assign to',
  attendees,
  current,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title?: string;
  attendees: string[];
  current: string | null;
  onSelect: (owner: string | null) => void;
  onClose: () => void;
}) {
  const [other, setOther] = useState('');
  const options: (string | null)[] = [...attendees, null];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable className="flex-1 items-center justify-end bg-black/40 sm:justify-center" onPress={onClose}>
        <Pressable className="w-full max-w-md rounded-t-3xl bg-white p-5 sm:rounded-3xl" onPress={(e) => e.stopPropagation()}>
          <View className="mb-3 flex-row items-center justify-between">
            <Text className="text-lg font-semibold text-slate-900">{title}</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close">
              <Icon name="close" size={22} />
            </Pressable>
          </View>
          <ScrollView className="max-h-80">
            {options.map((name) => {
              const selected = name === current;
              return (
                <Pressable
                  key={name ?? '__none'}
                  onPress={() => onSelect(name)}
                  className={`mb-1 flex-row items-center gap-3 rounded-xl px-3 py-3 ${selected ? 'bg-brand-50' : 'active:bg-slate-50'}`}
                >
                  <View className={`h-8 w-8 items-center justify-center rounded-full ${name ? 'bg-brand-100' : 'bg-slate-100'}`}>
                    {name ? (
                      <Text className="text-xs font-bold text-brand-700">{initials(name)}</Text>
                    ) : (
                      <Icon name="person-outline" size={15} />
                    )}
                  </View>
                  <Text className={`flex-1 text-base ${name ? 'text-slate-900' : 'text-slate-500'}`}>{name ?? 'Unassigned'}</Text>
                  {selected && <Icon name="checkmark" size={18} color={colors.brand} />}
                </Pressable>
              );
            })}
          </ScrollView>
          <View className="mt-3 flex-row items-end gap-2">
            <Field className="flex-1" placeholder="Someone else…" value={other} onChangeText={setOther} onSubmitEditing={() => other.trim() && onSelect(other.trim())} />
            <Button title="Set" size="sm" variant="secondary" disabled={!other.trim()} onPress={() => onSelect(other.trim())} className="py-3" />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')).toUpperCase();
}
