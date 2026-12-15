import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';

import { MeetingCard } from '@/components/MeetingCard';
import { Button, colors, Container, EmptyState, ErrorBanner, Icon, Loading } from '@/components/ui';
import { accountStats, listMeetings } from '@/lib/api';
import { useMeetingsChanged } from '@/lib/hooks';
import type { Meeting } from '@/lib/types';

export default function MeetingsScreen() {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [openActions, setOpenActions] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 300);
    return () => clearTimeout(t);
  }, [query]);

  const load = useCallback(async () => {
    try {
      const [list, stats] = await Promise.all([listMeetings(debounced), accountStats()]);
      setMeetings(list);
      setOpenActions(stats.openActions);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [debounced]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useMeetingsChanged(load);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const header = (
    <View className="pb-2 pt-1">
      <View className="flex-row items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5">
        <Icon name="search" size={18} color={colors.faint} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search meetings, people, decisions…"
          placeholderTextColor={colors.faint}
          className="flex-1 py-3 text-base text-slate-900"
          returnKeyType="search"
          accessibilityLabel="Search meetings"
        />
        {!!query && (
          <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityLabel="Clear search">
            <Icon name="close-circle" size={18} color={colors.faint} />
          </Pressable>
        )}
      </View>
      {openActions > 0 && !debounced && (
        <Link href="/actions" asChild>
          <Pressable className="mt-3 flex-row items-center gap-3 rounded-2xl bg-brand-600 p-4 active:bg-brand-700">
            <Icon name="checkbox" size={22} color={colors.white} />
            <Text className="flex-1 text-base font-semibold text-white">
              {openActions} open action item{openActions === 1 ? '' : 's'}
            </Text>
            <Icon name="arrow-forward" size={18} color={colors.white} />
          </Pressable>
        </Link>
      )}
      {error && (
        <View className="mt-3">
          <ErrorBanner message={error} onRetry={load} />
        </View>
      )}
      {!!meetings?.length && (
        <Text className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wider text-slate-500">
          {debounced ? `${meetings.length} result${meetings.length === 1 ? '' : 's'}` : 'Recent meetings'}
        </Text>
      )}
    </View>
  );

  if (!meetings && !error) return <Loading />;

  return (
    <FlatList
      data={meetings ?? []}
      keyExtractor={(m) => m.id}
      renderItem={({ item }) => (
        <Container>
          <MeetingCard meeting={item} />
        </Container>
      )}
      ListHeaderComponent={<Container>{header}</Container>}
      ListEmptyComponent={
        debounced ? (
          <EmptyState icon="search" title="No matches" body={`Nothing found for “${debounced}”. Try a name, topic or decision.`} />
        ) : (
          <EmptyState
            icon="mic-outline"
            title="No meetings yet"
            body="Upload a recording or paste a transcript and Minutely will pull out the decisions and action items."
            action={
              <Link href="/new" asChild>
                <Button title="Add your first meeting" icon="add" />
              </Link>
            }
          />
        )
      }
      contentContainerClassName="pb-10 pt-2"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} />}
    />
  );
}
