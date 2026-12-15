import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Linking, Platform, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { ActionItemRow } from '@/components/ActionItemRow';
import { EditMeetingModal, NameCorrectionsBanner, SummaryView, TranscriptView } from '@/components/MeetingSections';
import { ProcessingScreen } from '@/components/ProcessingScreen';
import { RecordingPlayer } from '@/components/RecordingPlayer';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Button, Card, Chip, colors, Container, EmptyState, ErrorBanner, Icon, Loading, Segmented } from '@/components/ui';
import { deleteMeeting, getMeetingDetail, knownAttendees, requeueMeeting, updateMeeting, updateSpeakerMap } from '@/lib/api';
import { confirmAsync, formatDate, formatDuration, notify } from '@/lib/format';
import { useMeetingWatcher } from '@/lib/hooks';
import { recordingAt, recordingEmbed, sourceInfo } from '@/lib/links';
import { isProcessing, type ActionItem, type MeetingDetail, type SeekRequest } from '@/lib/types';

type Tab = 'summary' | 'actions' | 'transcript';

export default function MeetingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [detail, setDetail] = useState<MeetingDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('actions');
  const [editing, setEditing] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  // Chapter jumps: to the in-page player (seek) or to a moment of the transcript (focusAt).
  const [seek, setSeek] = useState<SeekRequest | null>(null);
  const [focusAt, setFocusAt] = useState<SeekRequest | null>(null);

  const load = useCallback(async () => {
    try {
      setDetail(await getMeetingDetail(id));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    getMeetingDetail(id).then(
      (d) => !cancelled && (setDetail(d), setError(null)),
      (e: Error) => !cancelled && setError(e.message),
    );
    return () => {
      cancelled = true;
    };
  }, [id]);

  // Live status while the worker processes it; reload everything once it settles.
  useMeetingWatcher(detail?.meeting, (m) => {
    const settled = !isProcessing(m.status);
    if (settled && detail && isProcessing(detail.meeting.status)) load();
    else setDetail((d) => (d ? { ...d, meeting: { ...d.meeting, ...m } } : d));
  });

  if (error && !detail) {
    return (
      <Container className="pt-6">
        <ErrorBanner message={error} onRetry={load} />
      </Container>
    );
  }
  if (!detail) return <Loading />;

  const { meeting, transcript, summary, actionItems } = detail;
  const processing = isProcessing(meeting.status);
  const openCount = actionItems.filter((a) => !a.done).length;
  const duration = formatDuration(transcript?.duration_seconds);
  const source = sourceInfo(meeting);

  // Chapters play the in-page player when it can seek (browser <video>/<audio>); otherwise they open the
  // transcript at that moment, and a play button opens the original recording there (Fathom: ?timestamp=).
  const sourceUrl = meeting.source === 'link' ? meeting.source_url : null;
  const embed = sourceUrl ? recordingEmbed(sourceUrl) : null;
  const playsInPage = Platform.OS === 'web' && !!embed && embed.kind !== 'frame';
  const chapterLink = !playsInPage && sourceUrl ? (at: number) => recordingAt(sourceUrl, at) : undefined;
  const watchable = !!chapterLink && !!sourceUrl && recordingAt(sourceUrl, 0) !== null;
  const chapterHint = playsInPage
    ? 'Tap a chapter to play the recording from there.'
    : watchable
      ? `Tap a chapter to read that part of the transcript, or press play to watch it in ${embed?.provider ?? 'the original'}.`
      : 'Tap a chapter to read that part of the transcript.';
  const openChapter = (at: number) => {
    if (playsInPage) return setSeek({ at, n: Date.now() });
    setTab('transcript');
    setFocusAt({ at, n: Date.now() });
  };
  const changeTab = (next: Tab) => {
    setTab(next);
    setFocusAt(null);
  };

  const patchItem = (itemId: string, p: Partial<ActionItem>) =>
    setDetail((d) => (d ? { ...d, actionItems: d.actionItems.map((a) => (a.id === itemId ? { ...a, ...p } : a)) } : d));

  const retry = async (retranscribe: boolean) => {
    setBusy(retranscribe ? 'retranscribe' : 'retry');
    try {
      await requeueMeeting(meeting.id, retranscribe);
      await load();
    } catch (e) {
      notify('Could not restart processing', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const regenerate = async () => {
    const ok = await confirmAsync(
      'Regenerate summary?',
      'The summary and action items will be produced again from the transcript. Ticks and edits on action items will be cleared.',
      'Regenerate',
    );
    if (ok) await retry(false);
  };

  const remove = async () => {
    const ok = await confirmAsync('Delete meeting?', 'This permanently deletes the recording, transcript, summary and action items.', 'Delete', true);
    if (!ok) return;
    setBusy('delete');
    try {
      await deleteMeeting(meeting);
      router.back();
    } catch (e) {
      notify('Could not delete', (e as Error).message);
      setBusy(null);
    }
  };

  const assignSpeaker = async (label: string, name: string | null) => {
    if (!transcript) return;
    const next = { ...transcript.speaker_map };
    if (name) next[label] = name;
    else delete next[label];
    setDetail((d) => (d && d.transcript ? { ...d, transcript: { ...d.transcript, speaker_map: next } } : d));
    try {
      await updateSpeakerMap(transcript.id, next);
    } catch (e) {
      notify('Could not save speaker', (e as Error).message);
      load();
    }
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: meeting.title,
          header: () => (
            <ScreenHeader
              back
              right={
                <Pressable
                  onPress={() => {
                    knownAttendees().then(setSuggestions).catch(() => {});
                    setEditing(true);
                  }}
                  hitSlop={10}
                  className="flex-row items-center gap-1.5 rounded-lg px-2 py-1.5 active:bg-slate-200/60"
                  accessibilityRole="button"
                  accessibilityLabel="Edit meeting"
                >
                  <Icon name="create-outline" size={20} color={colors.brand} />
                  <Text className="text-base font-medium text-brand-600">Edit</Text>
                </Pressable>
              }
            />
          ),
        }}
      />
      {processing ? (
        <ProcessingScreen meeting={meeting} />
      ) : (
        <ScrollView
          ref={scrollRef}
          contentContainerClassName="pb-16"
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
            {/* Header */}
            <Text className="text-2xl font-bold leading-8 tracking-tight text-slate-900">{meeting.title}</Text>
            <View className="mt-1.5 flex-row flex-wrap items-center gap-x-3 gap-y-1">
              <Meta icon="calendar-outline" text={formatDate(meeting.meeting_date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} />
              <Meta icon={source.icon} text={source.label} />
              {duration && <Meta icon="time-outline" text={duration} />}
              {meeting.source_url && (
                <Pressable onPress={() => Linking.openURL(meeting.source_url!)} hitSlop={6} accessibilityRole="link" className="flex-row items-center gap-1">
                  <Icon name="open-outline" size={14} color={colors.brand} />
                  <Text className="text-sm font-medium text-brand-600">Open original</Text>
                </Pressable>
              )}
            </View>
            {meeting.attendees.length > 0 && (
              <View className="mt-3 flex-row flex-wrap gap-1.5">
                {meeting.attendees.map((a) => (
                  <Chip key={a} label={a} icon="person" tone="brand" />
                ))}
              </View>
            )}

            {sourceUrl && <RecordingPlayer key={sourceUrl} url={sourceUrl} seek={seek} />}

            {meeting.status === 'failed' && (
              <View className="mt-4 gap-3">
                <ErrorBanner message={meeting.error ?? 'Processing failed.'} />
                <View className="flex-row gap-2">
                  <Button title="Retry" icon="refresh" onPress={() => retry(false)} loading={busy === 'retry'} className="flex-1" />
                  {meeting.source !== 'transcript' && (
                    <Button
                      title={meeting.source === 'link' ? 'Fetch again' : 'Re-transcribe'}
                      variant="secondary"
                      icon={meeting.source === 'link' ? 'link-outline' : 'mic-outline'}
                      onPress={() => retry(true)}
                      loading={busy === 'retranscribe'}
                      className="flex-1"
                    />
                  )}
                </View>
              </View>
            )}

            {meeting.status === 'ready' && summary && (
              <>
                <NameCorrectionsBanner corrections={transcript?.name_corrections ?? []} />
                <View className="mt-5">
                  <Segmented
                    value={tab}
                    onChange={changeTab}
                    options={[
                      { value: 'actions', label: `Actions${actionItems.length ? ` (${openCount})` : ''}` },
                      { value: 'summary', label: 'Summary' },
                      { value: 'transcript', label: 'Transcript' },
                    ]}
                  />
                </View>

                {tab === 'summary' && <SummaryView summary={summary} onChapter={openChapter} chapterLink={chapterLink} chapterHint={chapterHint} />}

                {tab === 'actions' &&
                  (actionItems.length ? (
                    <Card className="mt-4 py-1">
                      {actionItems.map((item) => (
                        <ActionItemRow key={item.id} item={item} attendees={meeting.attendees} onChanged={(p) => patchItem(item.id, p)} />
                      ))}
                    </Card>
                  ) : (
                    <EmptyState icon="checkmark-done-outline" title="No action items" body="No follow-up tasks were found in this meeting." />
                  ))}

                {tab === 'transcript' && transcript && (
                  <TranscriptView
                    segments={transcript.segments}
                    speakerMap={transcript.speaker_map}
                    attendees={meeting.attendees}
                    onAssignSpeaker={assignSpeaker}
                    focusAt={focusAt}
                    scrollRef={scrollRef}
                  />
                )}

                <Text className="mt-6 text-center text-xs leading-5 text-slate-400">
                  {transcript?.engine === 'pasted'
                    ? 'From pasted transcript'
                    : transcript?.engine === 'fathom'
                      ? 'Transcript from Fathom'
                      : `Transcribed by ${transcript?.engine}`}{' '}
                  · summarised by {summary.model}
                  {meeting.processing_ms ? ` · processed in ${(meeting.processing_ms / 1000).toFixed(1)}s` : ''}
                </Text>
              </>
            )}

            <View className="mt-8 flex-row gap-2">
              {meeting.status === 'ready' && (
                <Button title="Regenerate" variant="secondary" icon="refresh" size="sm" onPress={regenerate} loading={busy === 'retry'} className="flex-1" />
              )}
              <Button title="Delete" variant="danger" icon="trash-outline" size="sm" onPress={remove} loading={busy === 'delete'} className="flex-1" />
            </View>
          </Container>
        </ScrollView>
      )}

      <EditMeetingModal
        visible={editing}
        title={meeting.title}
        attendees={meeting.attendees}
        suggestions={suggestions}
        onClose={() => setEditing(false)}
        onSave={async ({ title, attendees, rerun }) => {
          try {
            await updateMeeting(meeting.id, { title, attendees });
            if (rerun) await requeueMeeting(meeting.id, false);
            setEditing(false);
            await load();
          } catch (e) {
            notify('Could not save', (e as Error).message);
          }
        }}
      />
    </>
  );
}

function Meta({ icon, text }: { icon: Parameters<typeof Icon>[0]['name']; text: string }) {
  return (
    <View className="flex-row items-center gap-1">
      <Icon name={icon} size={14} />
      <Text className="text-sm text-slate-500">{text}</Text>
    </View>
  );
}
