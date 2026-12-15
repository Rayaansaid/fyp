import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';

import { initials } from '@/components/OwnerPicker';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Button, Card, Chip, colors, Container, EmptyState, ErrorBanner, Field, Icon, Loading, SectionTitle } from '@/components/ui';
import { addKnownName, deleteKnownName, listKnownNames, updateKnownName } from '@/lib/api';
import { cleanName, confirmAsync, parseAliases } from '@/lib/format';
import { useLoadOnFocus } from '@/lib/hooks';
import type { KnownName } from '@/lib/types';

const byName = (a: KnownName, b: KnownName) => a.name.localeCompare(b.name);

/** The existing entry with the same name (ignoring case and spacing), other than `selfId`. */
const duplicateOf = (names: readonly KnownName[], name: string, selfId?: string) =>
  names.find((n) => n.id !== selfId && cleanName(n.name).toLowerCase() === name.toLowerCase());

/** Name + "also heard as" inputs, shared by the add form and inline editing. */
function NameFields({
  name,
  aliases,
  onName,
  onAliases,
  onSubmit,
  autoFocus,
}: {
  name: string;
  aliases: string;
  onName: (v: string) => void;
  onAliases: (v: string) => void;
  onSubmit: () => void;
  autoFocus?: boolean;
}) {
  return (
    <View className="gap-3">
      <Field label="Name" value={name} onChangeText={onName} placeholder="e.g. Soo Wei" autoCapitalize="words" autoCorrect={false} autoFocus={autoFocus} maxLength={100} returnKeyType="next" />
      <Field
        label="Also heard as (optional)"
        value={aliases}
        onChangeText={onAliases}
        placeholder="e.g. Sui, Su Way"
        hint="Spellings the transcript gets wrong. Separate them with commas."
        autoCapitalize="words"
        autoCorrect={false}
        onSubmitEditing={onSubmit}
        returnKeyType="done"
      />
    </View>
  );
}

function NameRow({
  entry,
  all,
  onSaved,
  onDeleted,
}: {
  entry: KnownName;
  all: readonly KnownName[];
  onSaved: (row: KnownName) => void;
  onDeleted: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(entry.name);
  const [aliases, setAliases] = useState(entry.aliases.join(', '));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startEditing = () => {
    setName(entry.name);
    setAliases(entry.aliases.join(', '));
    setError(null);
    setEditing(true);
  };

  const save = async () => {
    const n = cleanName(name);
    if (!n) return setError('Enter a name.');
    const dup = duplicateOf(all, n, entry.id);
    if (dup) return setError(`${dup.name} is already on your name list.`);
    setBusy(true);
    setError(null);
    try {
      onSaved(await updateKnownName(entry.id, n, parseAliases(aliases, n)));
      setEditing(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!(await confirmAsync(`Remove ${entry.name}?`, 'Meetings that were already processed keep their corrections.', 'Remove'))) return;
    try {
      await deleteKnownName(entry.id);
      onDeleted(entry.id);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (editing) {
    return (
      <View className="gap-3 py-4">
        <NameFields name={name} aliases={aliases} onName={setName} onAliases={setAliases} onSubmit={save} autoFocus />
        {error && <ErrorBanner message={error} />}
        <View className="flex-row gap-2">
          <Button title="Save" icon="checkmark" size="sm" onPress={save} loading={busy} className="flex-1" />
          <Button title="Cancel" variant="secondary" size="sm" onPress={() => setEditing(false)} className="flex-1" />
        </View>
      </View>
    );
  }

  return (
    <View className="py-3.5">
      <View className="flex-row items-center gap-3">
        <View className="h-10 w-10 items-center justify-center rounded-full bg-brand-50">
          <Text className="text-sm font-bold text-brand-700">{initials(entry.name)}</Text>
        </View>
        <View className="flex-1">
          <Text className="text-base font-semibold text-slate-900">{entry.name}</Text>
          {entry.aliases.length > 0 ? (
            <View className="mt-1.5 flex-row flex-wrap gap-1.5">
              {entry.aliases.map((a) => (
                <Chip key={a} label={`heard “${a}”`} icon="ear-outline" />
              ))}
            </View>
          ) : (
            <Text className="mt-0.5 text-xs text-slate-500">Matched by sound and spelling</Text>
          )}
        </View>
        <Pressable onPress={startEditing} hitSlop={6} className="rounded-lg p-2 active:bg-slate-100" accessibilityRole="button" accessibilityLabel={`Edit ${entry.name}`}>
          <Icon name="create-outline" size={19} color={colors.muted} />
        </Pressable>
        <Pressable onPress={remove} hitSlop={6} className="rounded-lg p-2 active:bg-red-50" accessibilityRole="button" accessibilityLabel={`Remove ${entry.name}`}>
          <Icon name="trash-outline" size={19} color={colors.muted} />
        </Pressable>
      </View>
      {error && (
        <View className="mt-2">
          <ErrorBanner message={error} />
        </View>
      )}
    </View>
  );
}

export default function NamesScreen() {
  // Opened from a meeting's transcript ("Name spelled wrong?"), the back link returns to that meeting.
  const { from } = useLocalSearchParams<{ from?: string }>();
  const [names, setNames] = useState<KnownName[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [aliases, setAliases] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setNames(await listKnownNames());
      setLoadError(null);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);
  useLoadOnFocus(load);

  const add = async () => {
    const n = cleanName(name);
    if (!n) return setFormError('Enter a name.');
    const dup = duplicateOf(names ?? [], n);
    if (dup) return setFormError(`${dup.name} is already on your name list.`);
    setBusy(true);
    setFormError(null);
    try {
      const row = await addKnownName(n, parseAliases(aliases, n));
      setNames((prev) => [...(prev ?? []), row].sort(byName));
      setName('');
      setAliases('');
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const saved = (row: KnownName) => setNames((prev) => (prev ?? []).map((n) => (n.id === row.id ? row : n)).sort(byName));
  const deleted = (id: string) => setNames((prev) => (prev ?? []).filter((n) => n.id !== id));

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
      {from === 'meeting' && <Stack.Screen options={{ header: () => <ScreenHeader back backLabel="Meeting" backTo="/account" /> }} />}
      <ScrollView contentContainerClassName="pb-16" keyboardShouldPersistTaps="handled">
        <Container>
          <Text className="text-2xl font-bold tracking-tight text-slate-900" accessibilityRole="header">
            Name list
          </Text>
          <Text className="mt-1.5 text-sm leading-5 text-slate-600">
            People who often come up in your meetings. Minutely uses this list in every meeting, even when they aren&apos;t on the attendee list:
            Whisper listens out for these names, and close misspellings are corrected.
          </Text>

          <Card className="mt-4">
            <NameFields
              name={name}
              aliases={aliases}
              onName={(v) => (setName(v), setFormError(null))}
              onAliases={(v) => (setAliases(v), setFormError(null))}
              onSubmit={add}
            />
            {formError && (
              <View className="mt-3">
                <ErrorBanner message={formError} />
              </View>
            )}
            <Button title="Add to name list" icon="person-add-outline" onPress={add} loading={busy} disabled={!cleanName(name)} className="mt-4" />
          </Card>

          <View className="mt-3 flex-row gap-2.5 rounded-xl bg-brand-50 p-3">
            <Icon name="bulb-outline" size={16} color={colors.brand} />
            <Text className="flex-1 text-xs leading-5 text-brand-900">
              A name that sounds nothing like how it is transcribed (Soo Wei written as &ldquo;Sui&rdquo;) needs the wrong spelling under &ldquo;Also heard
              as&rdquo;. Every capitalised &ldquo;Sui&rdquo; then becomes &ldquo;Soo Wei&rdquo;.
            </Text>
          </View>

          {loadError && (
            <View className="mt-4">
              <ErrorBanner message={loadError} onRetry={load} />
            </View>
          )}

          {names === null && !loadError ? (
            <Loading />
          ) : names && names.length === 0 ? (
            <EmptyState icon="people-outline" title="No names yet" body="Add the people you meet with most, especially names the transcript tends to get wrong." />
          ) : names ? (
            <>
              <SectionTitle icon="people-outline">{`Your names (${names.length})`}</SectionTitle>
              <Card className="py-0">
                {names.map((n, i) => (
                  <View key={n.id} className={i > 0 ? 'border-t border-slate-100' : ''}>
                    <NameRow entry={n} all={names} onSaved={saved} onDeleted={deleted} />
                  </View>
                ))}
              </Card>
              <Text className="mt-3 text-xs leading-5 text-slate-500">
                Changes apply to meetings processed from now on. To fix a meeting you already have, open it and press Regenerate.
              </Text>
            </>
          ) : null}
        </Container>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
