import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';

import { ActionItemRow } from '@/components/ActionItemRow';
import { Card, Chip, colors, Container, EmptyState, ErrorBanner, Loading, Segmented } from '@/components/ui';
import { listActionItems } from '@/lib/api';
import type { ActionItemWithMeeting } from '@/lib/types';

type Filter = 'open' | 'done' | 'all';

export default function ActionsScreen() {
  const [items, setItems] = useState<ActionItemWithMeeting[] | null>(null);
  const [filter, setFilter] = useState<Filter>('open');
  const [owner, setOwner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems(await listActionItems());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const owners = useMemo(() => {
    const counts = new Map<string, number>();
    for (const i of items ?? []) if (i.owner && !i.done) counts.set(i.owner, (counts.get(i.owner) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
  }, [items]);

  const visible = (items ?? []).filter(
    (i) => (filter === 'all' || (filter === 'open' ? !i.done : i.done)) && (!owner || i.owner === owner),
  );
  const openCount = (items ?? []).filter((i) => !i.done).length;

  const patch = (id: string, p: Partial<ActionItemWithMeeting>) => setItems((xs) => xs?.map((x) => (x.id === id ? { ...x, ...p } : x)) ?? null);

  if (!items && !error) return <Loading />;

  return (
    <ScrollView
      contentContainerClassName="pb-16 pt-2"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.brand}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
    >
      <Container>
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'open', label: `Open (${openCount})` },
            { value: 'done', label: 'Done' },
            { value: 'all', label: 'All' },
          ]}
        />
        {owners.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-3" contentContainerClassName="gap-2">
            <Chip label="Everyone" selected={!owner} onPress={() => setOwner(null)} />
            {owners.map(([name, n]) => (
              <Chip key={name} label={`${name} · ${n}`} tone="brand" selected={owner === name} onPress={() => setOwner(owner === name ? null : name)} />
            ))}
          </ScrollView>
        )}

        {error && (
          <View className="mt-4">
            <ErrorBanner message={error} onRetry={load} />
          </View>
        )}

        {visible.length ? (
          <Card className="mt-4 py-1">
            {visible.map((item) => (
              <ActionItemRow
                key={item.id}
                item={item}
                attendees={item.meetings?.attendees ?? []}
                meeting={item.meetings}
                onChanged={(p) => patch(item.id, p)}
              />
            ))}
          </Card>
        ) : (
          <EmptyState
            icon={filter === 'open' ? 'checkmark-done-outline' : 'list-outline'}
            title={filter === 'open' ? (items?.length ? 'All caught up' : 'No action items yet') : 'Nothing here'}
            body={
              items?.length
                ? 'Completed items move to the Done tab.'
                : 'Action items from your meetings appear here, across every meeting, so nothing agreed gets forgotten.'
            }
          />
        )}
        {visible.length > 0 && (
          <Text className="mt-3 text-center text-xs text-slate-400">Tap an item to see the quote it came from · tap the owner to reassign</Text>
        )}
      </Container>
    </ScrollView>
  );
}
